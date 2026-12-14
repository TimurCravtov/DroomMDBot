import type { TransportClient } from '../client';
import { authorizationHeader } from './auth';
import { distanceMeters, type LatLng } from '../geo';
import type {
  Arrival,
  GeocodeResult,
  Itinerary,
  LngLat,
  LocationInfo,
  NewPlace,
  NewRouteCollection,
  Place,
  Route,
  RouteCollection,
  RoutePath,
  RouteDirection,
  SearchResults,
  Stop,
  Unsubscribe,
  Vehicle,
} from '../types';

/** Browser-local stand-in used for saved places when the server won't sign the user in. */
type LocalPart = Pick<
  TransportClient,
  | 'getSavedPlaces'
  | 'savePlace'
  | 'updatePlace'
  | 'deletePlace'
  | 'getCollections'
  | 'saveCollection'
  | 'updateCollection'
  | 'deleteCollection'
  | 'search'
>;

/** A failed API call, with the HTTP status so callers can tell "not signed in" apart. */
class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Talks to the Go server (see /server) for live transit data, address lookup and the
 * user's saved places. Saved places need a signed-in caller (Telegram, or an anonymous
 * browser account when the server allows it); if the server answers 401 they fall back to
 * `local`, so the app still works in a browser the server won't sign in.
 */
export class ApiClient implements TransportClient {
  private stops?: Promise<Stop[]>;
  private routes?: Promise<Route[]>;
  private readonly paths = new Map<string, Promise<RoutePath[]>>();

  constructor(
    private readonly baseUrl: string,
    private readonly local: LocalPart,
  ) {}

  getStops(): Promise<Stop[]> {
    // Static for hours: fetch once. A failure is not cached, so a retry can succeed.
    this.stops ??= this.json<Stop[]>('/stops').catch((e) => {
      this.stops = undefined;
      throw e;
    });
    return this.stops;
  }

  getRoutes(): Promise<Route[]> {
    this.routes ??= this.json<Route[]>('/routes').catch((e) => {
      this.routes = undefined;
      throw e;
    });
    return this.routes;
  }

  getRoutePaths(routeId: string): Promise<RoutePath[]> {
    let paths = this.paths.get(routeId);
    if (!paths) {
      paths = this.json<{
        paths: LngLat[][];
        /** directions[i] describes paths[i]. */
        directions?: { direction: RouteDirection; toward?: string }[];
      }>(`/routes/${encodeURIComponent(routeId)}/shapes`)
        .then((r) =>
          r.paths.map((points, i) => ({
            points,
            direction: r.directions?.[i]?.direction,
            toward: r.directions?.[i]?.toward,
          })),
        )
        .catch((e) => {
          this.paths.delete(routeId);
          throw e;
        });
      this.paths.set(routeId, paths);
    }
    return paths;
  }

  getArrivals(stopId: string): Promise<Arrival[]> {
    return this.json<Arrival[]>(`/stops/${encodeURIComponent(stopId)}/arrivals`);
  }

  async search(query: string): Promise<SearchResults> {
    const [remote, local] = await Promise.all([
      this.json<SearchResults>(`/search?q=${encodeURIComponent(query)}`),
      this.local.search(query),
    ]);
    return { routes: remote.routes, stops: remote.stops, places: local.places };
  }

  subscribeVehicles(
    routeIds: readonly string[],
    onData: (vehicles: Vehicle[]) => void,
  ): Unsubscribe {
    const query = routeIds.length ? `?routes=${routeIds.map(encodeURIComponent).join(',')}` : '';
    // EventSource reconnects by itself if the connection drops.
    const source = new EventSource(`${this.baseUrl}/vehicles/stream${query}`);
    source.onmessage = (event) => {
      try {
        onData(JSON.parse(event.data) as Vehicle[]);
      } catch {
        // ignore a malformed frame; the next one replaces it
      }
    };
    return () => source.close();
  }

  async getSavedPlaces(): Promise<Place[]> {
    try {
      return await this.json<Place[]>('/me/places', { auth: true });
    } catch (e) {
      if (isUnauthorized(e)) return this.local.getSavedPlaces();
      throw e;
    }
  }

  async savePlace(place: NewPlace): Promise<Place> {
    try {
      return await this.json<Place>('/me/places', { method: 'POST', body: place, auth: true });
    } catch (e) {
      if (isUnauthorized(e)) return this.local.savePlace(place);
      throw e;
    }
  }

  async updatePlace(place: Place): Promise<Place> {
    try {
      return await this.json<Place>(`/me/places/${encodeURIComponent(place.id)}`, {
        method: 'PUT',
        body: place,
        auth: true,
      });
    } catch (e) {
      // Not signed in, or the place only ever existed in the local fallback.
      if (isUnauthorized(e) || (e instanceof HttpError && e.status === 404)) {
        return this.local.updatePlace(place);
      }
      throw e;
    }
  }

  async deletePlace(placeId: string): Promise<void> {
    try {
      await this.json<void>(`/me/places/${encodeURIComponent(placeId)}`, {
        method: 'DELETE',
        auth: true,
      });
    } catch (e) {
      // Not signed in, or the place only ever existed in the local fallback.
      if (isUnauthorized(e) || (e instanceof HttpError && e.status === 404)) {
        return this.local.deletePlace(placeId);
      }
      throw e;
    }
  }

  async getCollections(): Promise<RouteCollection[]> {
    try {
      return await this.json<RouteCollection[]>('/me/collections', { auth: true });
    } catch (e) {
      if (isUnauthorized(e)) return this.local.getCollections();
      throw e;
    }
  }

  async saveCollection(collection: NewRouteCollection): Promise<RouteCollection> {
    try {
      return await this.json<RouteCollection>('/me/collections', {
        method: 'POST',
        body: collection,
        auth: true,
      });
    } catch (e) {
      if (isUnauthorized(e)) return this.local.saveCollection(collection);
      throw e;
    }
  }

  async updateCollection(collection: RouteCollection): Promise<RouteCollection> {
    try {
      return await this.json<RouteCollection>(
        `/me/collections/${encodeURIComponent(collection.id)}`,
        { method: 'PUT', body: collection, auth: true },
      );
    } catch (e) {
      if (isUnauthorized(e) || (e instanceof HttpError && e.status === 404)) {
        return this.local.updateCollection(collection);
      }
      throw e;
    }
  }

  async deleteCollection(collectionId: string): Promise<void> {
    try {
      await this.json<void>(`/me/collections/${encodeURIComponent(collectionId)}`, {
        method: 'DELETE',
        auth: true,
      });
    } catch (e) {
      if (isUnauthorized(e) || (e instanceof HttpError && e.status === 404)) {
        return this.local.deleteCollection(collectionId);
      }
      throw e;
    }
  }

  async setLanguage(language: string): Promise<void> {
    await this.json<void>('/me/language', { method: 'PUT', body: { language }, auth: true });
  }

  planTrip(from: LatLng, to: LatLng): Promise<Itinerary[]> {
    return this.json<Itinerary[]>(`/plan?from=${from.lat},${from.lng}&to=${to.lat},${to.lng}`);
  }

  async geocode(query: string): Promise<GeocodeResult[]> {
    if (query.trim().length < 2) return [];
    try {
      return await this.json<GeocodeResult[]>(`/geocode?q=${encodeURIComponent(query)}`);
    } catch {
      return []; // the geocoder being down shouldn't break typing in the search box
    }
  }

  async describeLocation(lat: number, lng: number): Promise<LocationInfo> {
    const stops = await this.getStops();
    let nearestStop: Stop | null = null;
    let best = Infinity;
    for (const stop of stops) {
      const d = distanceMeters({ lat, lng }, stop);
      if (d < best) {
        best = d;
        nearestStop = stop;
      }
    }
    return {
      nearestStop,
      distanceMeters: Number.isFinite(best) ? Math.round(best) : 0,
    };
  }

  private async json<T>(
    path: string,
    options: { method?: string; body?: unknown; auth?: boolean } = {},
  ): Promise<T> {
    const headers: Record<string, string> = {};
    if (options.auth) headers.Authorization = authorizationHeader();
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';

    const response = await fetch(`${this.baseUrl}${path}`, {
      method: options.method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    if (!response.ok) {
      throw new HttpError(response.status, `${path}: ${response.status} ${response.statusText}`);
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }
}

const isUnauthorized = (e: unknown) => e instanceof HttpError && e.status === 401;
