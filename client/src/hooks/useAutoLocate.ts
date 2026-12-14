import { useEffect } from 'react';
import { useMap } from 'react-map-gl/maplibre';
import { MAP_ID } from '../components/TransitMap';
import { canLocateSilently, getCurrentLocation } from '../map/geolocation';
import { MOLDOVA_BOUNDS } from '../map/mapStyles';
import type { UserLocation } from '../map/types';

const ZOOM_ON_START = 15;

/**
 * Finds the user when the app opens, but only if they have already allowed location (so no
 * permission prompt appears out of the blue): the blue dot is shown and the map moves to it,
 * unless the user has already started moving it themselves, or `moveMap` is off (the app was
 * opened on something else, such as a linked route, that the map is already framing).
 * Does nothing when the position is outside Moldova, where the map cannot go, or on any failure.
 */
export function useAutoLocate(
  onLocated: (location: UserLocation) => void,
  { moveMap = true }: { moveMap?: boolean } = {},
) {
  const map = useMap()[MAP_ID];

  useEffect(() => {
    if (!map) return;
    let cancelled = false;
    // A fix can take several seconds; if the user has already started moving the map, leave it be.
    let userMovedMap = false;
    const onUserMove = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) userMovedMap = true;
    };
    map.on('movestart', onUserMove);
    void (async () => {
      if (!(await canLocateSilently())) return;
      const location = await getCurrentLocation();
      const [west, south, east, north] = MOLDOVA_BOUNDS;
      const inside =
        location.lng >= west && location.lng <= east && location.lat >= south && location.lat <= north;
      if (cancelled || !inside) return;
      onLocated(location);
      if (moveMap && !userMovedMap) map.flyTo({ center: [location.lng, location.lat], zoom: ZOOM_ON_START });
    })().catch(() => {});
    return () => {
      cancelled = true;
      map.off('movestart', onUserMove);
    };
    // Once per map, not again when the callback's identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);
}
