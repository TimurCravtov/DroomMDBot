import { useEffect, useRef, useState } from 'react';
import { ArrivalsPanel } from './components/ArrivalsPanel';
import { CompassButton, LocateButton, ZoomButtons } from './components/MapControls';
import { MapCredits } from './components/MapCredits';
import { RoutePicker, type RoutesTab } from './components/RoutePicker';
import { DirectionsPanel } from './components/DirectionsPanel';
import { PickLocation, type PickedLocation, type PickPurpose } from './components/PickLocation';
import { PlaceCard } from './components/PlaceCard';
import { SearchBar, type SearchShortcut } from './components/SearchBar';
import { SelectedRoutes } from './components/SelectedRoutes';
import { RouteColorsProvider } from './components/RouteColors';
import { SettingsMenu } from './components/SettingsMenu';
import { StyleSwitcher } from './components/StyleSwitcher';
import { TransitMap } from './components/TransitMap';
import { useAutoLocate } from './hooks/useAutoLocate';
import { useLanguageSync } from './hooks/useLanguageSync';
import { useTheme } from './hooks/useTheme';
import { useI18n } from './i18n';
import {
  useArrivals,
  useCollections,
  useRoutePaths,
  useRoutes,
  useSavedPlaces,
  useStops,
  useVehicles,
} from './hooks/useTransport';
import { routeIdsFromUrl } from './map/deepLink';
import { loadMapStyleId, saveMapStyleId, type MapStyleId } from './map/mapStyles';
import type { Itinerary, Place, Route, Stop, Vehicle } from './api';
import { getCurrentLocation } from './map/geolocation';
import { haptic } from './native';
import type { Endpoint, UserLocation } from './map/types';

export function App() {
  const { t } = useI18n();
  const { data: routes = [] } = useRoutes();
  const { data: stops = [] } = useStops();
  // Opened from a link that names routes (the bot's buttons): start with those shown.
  const [linkedRouteIds] = useState(routeIdsFromUrl);
  const [routeIds, setRouteIds] = useState<string[]>(linkedRouteIds);
  // A link can name routes that no longer exist; once the route list is known, drop those.
  const linkChecked = useRef(linkedRouteIds.length === 0);
  useEffect(() => {
    if (linkChecked.current || routes.length === 0) return;
    linkChecked.current = true;
    setRouteIds((ids) => ids.filter((id) => routes.some((r) => r.id === id)));
  }, [routes]);
  const [stopId, setStopId] = useState<string | null>(null);
  const { places, save: savePlace, update: updatePlace, remove: removePlace } = useSavedPlaces();
  const {
    collections,
    save: saveCollection,
    update: updateCollection,
    remove: removeCollection,
  } = useCollections();
  const [focusedPlace, setFocusedPlace] = useState<Place | null>(null);
  // A saved place whose name, icon or position is being changed on the map.
  const [editingPlace, setEditingPlace] = useState<Place | null>(null);
  // Set while the user is choosing a point on the map; says what the point is for.
  const [pickPurpose, setPickPurpose] = useState<PickPurpose | null>(null);
  // Journey planning: the two ends (null = the panel is closed) and the itinerary drawn.
  const [directions, setDirections] = useState<{ from: Endpoint | null; to: Endpoint | null } | null>(
    null,
  );
  const [plannedItinerary, setPlannedItinerary] = useState<Itinerary | null>(null);
  // The panel shrinks to a summary bar once an itinerary is chosen.
  const [directionsCompact, setDirectionsCompact] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [routesOpen, setRoutesOpen] = useState(false);
  const [routesTab, setRoutesTab] = useState<RoutesTab>('routes');
  const [userLocation, setUserLocation] = useState<UserLocation | null>(null);
  const { preference: theme, setPreference: setTheme } = useTheme();
  const [mapStyleId, setMapStyleId] = useState<MapStyleId>(loadMapStyleId);
  // The map frames the linked routes; finding the user must not pull it away from them.
  useLanguageSync();
  useAutoLocate(setUserLocation, { moveMap: linkedRouteIds.length === 0 });

  const changeMapStyle = (id: MapStyleId) => {
    setMapStyleId(id);
    saveMapStyleId(id);
  };

  const vehicles = useVehicles(routeIds);
  const routePaths = useRoutePaths(routeIds);
  const { data: arrivals, error } = useArrivals(stopId);

  const selectedStop = stops.find((s) => s.id === stopId) ?? null;
  const selectedRoutes = routeIds
    .map((id) => routes.find((r) => r.id === id))
    .filter((r): r is Route => !!r);

  const picking = pickPurpose !== null || editingPlace !== null;
  const directionsOpen = directions !== null;

  // Stops and places are mutually exclusive selections: only one card at a time.
  const selectStop = (id: string | null) => {
    setStopId(id);
    if (id) {
      setFocusedPlace(null);
      haptic('select');
    }
  };
  const focusPlace = (place: Place) => {
    setStopId(null);
    setFocusedPlace(place);
    haptic('select');
  };

  /** The device's position as a journey end; also shows it on the map. */
  const myLocationEndpoint = async (): Promise<Endpoint> => {
    const location = await getCurrentLocation();
    setUserLocation(location);
    return { label: t('place.myLocation'), lat: location.lat, lng: location.lng, kind: 'me' };
  };

  const openDirections = (ends: { from?: Endpoint; to?: Endpoint }) => {
    setDirections({ from: ends.from ?? null, to: ends.to ?? null });
    setDirectionsCompact(false);
    if (!ends.from) {
      // Start from where the user is, when that can be found; otherwise they choose.
      myLocationEndpoint().then(
        (me) => setDirections((d) => (d && !d.from ? { ...d, from: me } : d)),
        () => {},
      );
    }
  };

  const closeDirections = () => {
    setDirections(null);
    setPlannedItinerary(null);
    setDirectionsCompact(false);
  };

  const handleShortcut = (shortcut: SearchShortcut) => {
    if (shortcut === 'directions') openDirections({});
    else setPickPurpose(shortcut === 'add' ? 'custom' : shortcut === 'map' ? 'pin' : shortcut);
  };

  const confirmPick = async (picked: PickedLocation) => {
    const purpose = pickPurpose;
    setPickPurpose(null);
    if (!purpose) return;
    const { lat, lng } = picked;
    if (purpose === 'from' || purpose === 'to') {
      const endpoint: Endpoint = {
        label: picked.address ?? picked.description,
        lat,
        lng,
        kind: 'map',
      };
      setDirections((d) => ({ from: d?.from ?? null, to: d?.to ?? null, [purpose]: endpoint }));
      return;
    }
    if (purpose === 'pin') {
      focusPlace({ id: 'pin', kind: 'pin', label: t('place.dropped'), lat, lng });
      return;
    }
    const label =
      purpose === 'home'
        ? t('place.home')
        : purpose === 'work'
          ? t('place.work')
          : picked.name.trim() || picked.address || picked.description;
    focusPlace(
      await savePlace({
        kind: purpose,
        label,
        lat,
        lng,
        address: picked.address ?? undefined,
        icon: purpose === 'custom' ? picked.icon : undefined,
      }),
    );
  };

  const saveEdit = async (picked: PickedLocation) => {
    const place = editingPlace;
    setEditingPlace(null);
    if (!place) return;
    const custom = place.kind === 'custom';
    focusPlace(
      await updatePlace({
        ...place,
        // Home and work keep their fixed names; only a custom place can be renamed or re-iconed.
        label: custom ? picked.name.trim() || place.label : place.label,
        icon: custom ? picked.icon : place.icon,
        lat: picked.lat,
        lng: picked.lng,
        address: picked.address ?? undefined,
      }),
    );
  };

  const showStopArrivals = (stop: Stop) => selectStop(stop.id);

  // Clicking a vehicle shows its route: it becomes the selection if nothing was
  // selected (which means "all routes"), and is added to it otherwise.
  const selectVehicle = (vehicle: Vehicle) => {
    haptic('tap');
    setRouteIds((ids) => (ids.includes(vehicle.routeId) ? ids : [...ids, vehicle.routeId]));
  };

  // Markers for saved places, plus the temporary dropped pin.
  // The one being edited is left off: the pin on the screen's centre stands in for it.
  const mapPlaces = (focusedPlace?.kind === 'pin' ? [...places, focusedPlace] : places).filter(
    (p) => p.id !== editingPlace?.id,
  );

  // While the search bar is expanded or a map point is being picked, the rest fades away.
  const fade = (hide: boolean) =>
    `transition-opacity duration-300 ${hide ? 'pointer-events-none opacity-0' : ''}`;
  const hideWhenSearching = fade(searchOpen || picking || directionsOpen);
  const hideOnlyWhenSearching = fade(searchOpen);

  return (
    <RouteColorsProvider routes={routes}>
      <div className="relative h-dvh w-screen overflow-hidden">
        {/* z-0 makes the map its own layer, so its markers (which carry z-indexes) stay under the cards. */}
        <div className="absolute inset-0 z-0">
          <TransitMap
            stops={stops}
            routes={routes}
            vehicles={vehicles}
            selectedStop={selectedStop}
            itinerary={plannedItinerary}
            directionsCompact={directionsCompact}
            selectedRoutes={selectedRoutes}
            routePaths={routePaths}
            userLocation={userLocation}
            mapStyleId={mapStyleId}
            places={mapPlaces}
            focusedPlace={focusedPlace}
            onSelectStop={selectStop}
            onSelectPlace={focusPlace}
            onSelectVehicle={selectVehicle}
          />
        </div>

        <MapCredits mapStyleId={mapStyleId} />

        <div className={`absolute bottom-[calc(var(--sab)+1rem)] right-[calc(var(--sar)+0.75rem)] z-10 flex items-center gap-2 ${hideOnlyWhenSearching}`}>
          <ZoomButtons />
          <LocateButton onLocated={setUserLocation} />
        </div>

        <div className={`absolute bottom-[calc(var(--sab)+4rem)] left-[calc(var(--sal)+0.75rem)] z-20 ${hideWhenSearching}`}>
          <RoutePicker
            routes={routes}
            selectedRouteIds={routeIds}
            onChange={setRouteIds}
            open={routesOpen}
            onOpenChange={setRoutesOpen}
            tab={routesTab}
            onTabChange={setRoutesTab}
            collections={collections}
            onSaveCollection={(name, routeIds) => saveCollection({ name, routeIds })}
            onUpdateCollection={updateCollection}
            onDeleteCollection={removeCollection}
          />
        </div>

        <div className={`absolute left-[calc(var(--sal)+1rem)] top-[calc(var(--sat)+1rem)] z-[1000] ${hideWhenSearching}`}>
          <SettingsMenu
            theme={theme}
            onThemeChange={setTheme}
            mapStyleId={mapStyleId}
            onMapStyleChange={changeMapStyle}
          />
        </div>

        <div className={`absolute right-[calc(var(--sar)+1rem)] top-[calc(var(--sat)+1rem)] z-[1000] flex gap-2 ${hideWhenSearching}`}>
          <StyleSwitcher value={mapStyleId} onChange={changeMapStyle} />
          <CompassButton />
        </div>

        <SearchBar
          expanded={searchOpen}
          onExpandedChange={setSearchOpen}
          hidden={picking || directionsOpen}
          places={places}
          routes={routes}
          selectedRouteIds={routeIds}
          onRoutesChange={setRouteIds}
          onViewMoreRoutes={() => {
            setRoutesTab('routes');
            setRoutesOpen(true);
          }}
          collections={collections}
          onShowCollection={setRouteIds}
          onViewMoreFavourites={() => {
            setRoutesTab('favourites');
            setRoutesOpen(true);
          }}
          onSelectStop={selectStop}
          onSelectPlace={focusPlace}
          onSelectLocation={(l) =>
            focusPlace({
              id: 'pin',
              kind: 'pin',
              label: l.label,
              address: l.detail,
              lat: l.lat,
              lng: l.lng,
            })
          }
          onShortcut={handleShortcut}
          onSelectRoute={(id) => setRouteIds([id])}
        />

        {selectedRoutes.length > 0 && (
          <div
            className={`pointer-events-none absolute inset-x-4 top-[calc(var(--sat)+4.75rem)] z-[1000] flex justify-center ${hideWhenSearching}`}
          >
            {/* Faded out is not enough: this layer sits over the search shortcuts, so it
                must stop catching clicks too, or a tap on "Home" lands on an invisible chip. */}
            <div
              className={`max-w-full ${
                searchOpen || picking || directionsOpen ? 'pointer-events-none' : 'pointer-events-auto'
              }`}
            >
              <SelectedRoutes
                routes={selectedRoutes}
                routePaths={routePaths}
                onRemove={(id) => setRouteIds((ids) => ids.filter((x) => x !== id))}
                onClear={() => setRouteIds([])}
              />
            </div>
          </div>
        )}

        {selectedStop && (
          <div
            className={`absolute bottom-[calc(var(--sab)+7rem)] left-4 right-4 z-10 sm:right-auto sm:w-80 ${hideWhenSearching}`}
          >
            <ArrivalsPanel
              stop={selectedStop}
              arrivals={arrivals}
              error={error}
              selectedRouteIds={routeIds}
              // Only this route, so the map isn't left holding what was shown before;
              // tapping the route that is already alone on the map hides it again.
              onSelectRoute={(id) =>
                setRouteIds((ids) => (ids.length === 1 && ids[0] === id ? [] : [id]))
              }
              onClose={() => setStopId(null)}
            />
          </div>
        )}

        {focusedPlace && (
          <div
            className={`absolute bottom-[calc(var(--sab)+7rem)] left-4 right-4 z-10 sm:right-auto sm:w-80 ${hideWhenSearching}`}
          >
            <PlaceCard
              place={focusedPlace}
              onClose={() => setFocusedPlace(null)}
              onRemove={
                focusedPlace.kind === 'pin'
                  ? undefined
                  : () => {
                      void removePlace(focusedPlace.id);
                      setFocusedPlace(null);
                    }
              }
              onEdit={
                focusedPlace.kind === 'pin'
                  ? undefined
                  : () => {
                      setEditingPlace(focusedPlace);
                      setFocusedPlace(null);
                    }
              }
              onShowStop={showStopArrivals}
              onDirections={() =>
                openDirections({
                  to: {
                    label: focusedPlace.label,
                    lat: focusedPlace.lat,
                    lng: focusedPlace.lng,
                    kind: 'place',
                  },
                })
              }
            />
          </div>
        )}

        {directions && (
          <DirectionsPanel
            from={directions.from}
            to={directions.to}
            onChange={setDirections}
            places={places}
            hidden={picking}
            onClose={closeDirections}
            onItineraryChange={setPlannedItinerary}
            onUseMyLocation={myLocationEndpoint}
            onPickOnMap={setPickPurpose}
            compact={directionsCompact}
            onCompactChange={setDirectionsCompact}
          />
        )}

        {editingPlace && (
          <PickLocation
            purpose={editingPlace.kind}
            editing={editingPlace}
            onConfirm={(picked) => void saveEdit(picked)}
            onCancel={() => {
              focusPlace(editingPlace);
              setEditingPlace(null);
            }}
          />
        )}

        {pickPurpose && (
          <PickLocation
            purpose={pickPurpose}
            onConfirm={(picked) => void confirmPick(picked)}
            onCancel={() => setPickPurpose(null)}
          />
        )}
      </div>
    </RouteColorsProvider>
  );
}
