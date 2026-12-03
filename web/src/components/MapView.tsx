import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource, Map as MLMap, MapLayerMouseEvent, PaddingOptions, SymbolLayerSpecification } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useEffect, useRef, useState } from 'react'
import { AREAS, areaBySlug } from '../lib/areas'
import { inCity, setMyPlace, setPicking, useMyPlace, usePicking } from '../lib/myplace'
import { GROUP_OF, LABEL, loadPlaces, type Near, type Nearby } from '../lib/places'
import type { Theme } from '../lib/theme'
import type { Listing } from '../lib/types'

// Vite pre-bundles MapLibre, which breaks its own worker lookup; hand it a bundled worker.
maplibregl.setWorkerUrl(workerUrl)

const STYLES: Record<Theme, string> = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
}
// Esri World Imagery: free satellite photos, credited on the map.
const SATELLITE = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
const KOLKATA: [number, number] = [88.39, 22.57]
const PITCH = 55
const BEARING = -17
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

function readText(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function saveText(key: string, v: string) {
  try {
    localStorage.setItem(key, v)
  } catch {
    /* private mode */
  }
}
function readPref(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key)
    return v === null ? fallback : v === 'on'
  } catch {
    return fallback
  }
}
function savePref(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? 'on' : 'off')
  } catch {
    /* private mode: the choice just isn't remembered */
  }
}

/** MapLibre wants sRGB strings; resolve our OKLCH tokens through a 1px canvas. */
function token(name: string): string {
  const css = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  const c = document.createElement('canvas')
  c.width = c.height = 1
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = css
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
  return `rgb(${r}, ${g}, ${b})`
}

/** A stretchable pill drawn at 2x, so price tags of any width share one image. */
function pill(fill: string, edge: string): { width: number; height: number; data: Uint8Array } {
  const w = 48, h = 44, r = 22
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  ctx.beginPath()
  ctx.roundRect(1, 1, w - 2, h - 2, r - 1)
  ctx.fillStyle = fill
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = edge
  ctx.stroke()
  return { width: w, height: h, data: new Uint8Array(ctx.getImageData(0, 0, w, h).data.buffer) }
}

/** ₹12k, ₹7.5k, ₹1.2L: short enough to sit on the map. */
export function shortRent(n: number): string {
  if (n >= 100000) return `₹${Number((n / 100000).toFixed(1))}L`
  if (n >= 1000) return `₹${Number((n / 1000).toFixed(1))}k`
  return `₹${n}`
}

function toGeoJSON(points: Listing[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: points
      .filter((l) => l.lat != null && l.lng != null)
      .map((l) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [l.lng!, l.lat!] },
        // ln(rent) lets a cluster show the geometric mean: a typical rent that one typo can't drag up.
        properties: { id: l.id, rent: l.rent, label: shortRent(l.rent), ln: Math.log(Math.max(1, l.rent)) },
      })),
  }
}

/** A ring of `m` metres around a point, as a line. */
function ring(lng: number, lat: number, m: number): GeoJSON.Feature {
  const coords: [number, number][] = []
  const dLat = m / 111_320
  const dLng = m / (111_320 * Math.cos((lat * Math.PI) / 180))
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * 2 * Math.PI
    coords.push([lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)])
  }
  return { type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: { label: m >= 1000 ? '1 km' : `${m} m` } }
}

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

const AREA_FC: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: AREAS.map((a) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [a.lng, a.lat] }, properties: { slug: a.slug, name: a.name } })),
}

/** The typical rent of a cluster, written like a pin: ₹14k, ₹1.2L. Mirrors shortRent. */
const TYPICAL: maplibregl.ExpressionSpecification = ['^', ['e'], ['/', ['get', 'ln'], ['get', 'point_count']]]
const CLUSTER_LABEL: maplibregl.ExpressionSpecification = [
  'format',
  ['case',
    ['>=', TYPICAL, 100000], ['concat', '~₹', ['to-string', ['/', ['round', ['/', TYPICAL, 10000]], 10]], 'L'],
    ['concat', '~₹', ['to-string', ['/', ['round', ['/', TYPICAL, 500]], 2]], 'k']],
  { 'font-scale': 1 },
  '\n', {},
  ['concat', ['get', 'point_count_abbreviated'], ' places'],
  { 'font-scale': 0.74, 'text-font': ['literal', ['Noto Sans Regular']] },
]

function nearbyGeoJSON(n: Nearby | null, at: Listing | null): { places: GeoJSON.FeatureCollection; rings: GeoJSON.FeatureCollection } {
  if (!n || !at || at.lat == null || at.lng == null) return { places: EMPTY_FC, rings: EMPTY_FC }
  return {
    places: {
      type: 'FeatureCollection',
      features: n.around
        .filter((p) => p.cat !== 'metro')
        .map((p) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, properties: { group: GROUP_OF[p.cat], name: p.name || LABEL[p.cat] } })),
    },
    rings: { type: 'FeatureCollection', features: [ring(at.lng, at.lat, 500), ring(at.lng, at.lat, 1000)] },
  }
}

/** Street follows the app's light or dark theme; Night is always the dark city with the yellow glow up. */
export type Mode = 'street' | 'night' | 'sat'
const MODES: { id: Mode; label: string }[] = [
  { id: 'street', label: 'Street' },
  { id: 'night', label: 'Night' },
  { id: 'sat', label: 'Satellite' },
]
type Look = { threeD: boolean; mode: Mode; glow: boolean; names: boolean; metro: boolean }
const METRO_LAYERS = ['metro-casing', 'metro', 'metro-stations', 'metro-names']
const show = (m: MLMap, id: string, on: boolean) => m.getLayer(id) && m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')
const styleFor = (mode: Mode, theme: Theme) => (mode === 'night' ? STYLES.dark : STYLES[theme])

/** Street map: the basemap's own fills. Satellite: photos under its roads and names, fills off. */
function applyLook(m: MLMap, fills: string[], { threeD, mode, glow, names, metro }: Look) {
  const sat = mode === 'sat'
  show(m, 'satellite', sat)
  for (const id of fills) show(m, id, !sat && (id !== 'building' || !threeD))
  show(m, 'buildings-3d', threeD)
  if (m.getLayer('buildings-3d')) m.setPaintProperty('buildings-3d', 'fill-extrusion-opacity', sat ? 0.4 : mode === 'night' ? 0.75 : 0.9)
  show(m, 'glow', glow)
  show(m, 'area-names', names)
  for (const id of METRO_LAYERS) show(m, id, metro)
}

/** Colours for our own layers on the Night map, whatever the app's theme (tokens follow the theme). */
const NIGHT = { ink: 'rgb(242, 239, 232)', paper: 'rgb(24, 23, 21)', surface: 'rgb(30, 29, 27)', block: 'rgb(58, 55, 50)' }

const TAG_LAYOUT: SymbolLayerSpecification['layout'] = {
  'text-field': ['get', 'label'],
  'text-font': ['Noto Sans Bold'],
  'text-size': 12.5,
  'icon-text-fit': 'both',
  'icon-text-fit-padding': [3, 9, 3, 9],
  'icon-allow-overlap': true,
  'text-allow-overlap': true,
}

type Props = {
  points: Listing[]
  area: string | null
  focus?: Listing | null
  selected?: Listing | null
  onSelect?: (id: string) => void
  theme: Theme
  padding: PaddingOptions
  nearby?: Nearby | null
  place?: Near | null
  /** Tapping an area's name on the map picks that area. */
  onArea?: (slug: string) => void
}

export function MapView({ points, area, focus = null, selected = null, onSelect, theme, padding, nearby = null, place = null, onArea }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<MLMap | null>(null)
  const ready = useRef(false)
  const latest = useRef({ points, focus, selected, nearby })
  latest.current = { points, focus, selected, nearby }
  const pick = useRef(onSelect)
  pick.current = onSelect
  const pickArea = useRef(onArea)
  pickArea.current = onArea
  const picking = usePicking()
  const pickingRef = useRef(false)
  pickingRef.current = picking
  const [pickMsg, setPickMsg] = useState('')
  const myPlace = useMyPlace()
  const [threeD, setThreeD] = useState(() => readPref('krf-map-3d', true))
  const [mode, setMode] = useState<Mode>(() => {
    const v = readText('krf-map-mode')
    if (v === 'street' || v === 'night' || v === 'sat') return v
    return readPref('krf-map-sat', false) ? 'sat' : 'street'
  })
  const [glow, setGlow] = useState(() => readPref('krf-map-glow', true))
  const [names, setNames] = useState(() => readPref('krf-map-names', true))
  const [metro, setMetro] = useState(() => readPref('krf-map-metro', true))
  const [layers, setLayers] = useState(false)
  const needle = useRef<SVGGElement>(null)
  const [turned, setTurned] = useState(false)
  const look = useRef<Look>({ threeD, mode, glow, names, metro })
  look.current = { threeD, mode, glow, names, metro }
  const fills = useRef<string[]>([])
  const styleUrl = useRef(styleFor(mode, theme))
  const firstPadding = useRef(padding)
  const pad = useRef(padding)
  pad.current = padding

  const drawFocus = () => {
    const m = map.current
    if (!m || !ready.current) return
    const { focus: f, selected: s } = latest.current
    const list = [s, f].filter((x): x is Listing => !!x)
    const unique = list.filter((x, i) => list.findIndex((y) => y.id === x.id) === i)
    ;(m.getSource('focus') as GeoJSONSource | undefined)?.setData(toGeoJSON(unique))
  }
  const drawRef = useRef(drawFocus)
  drawRef.current = drawFocus

  const drawNearby = () => {
    const m = map.current
    if (!m || !ready.current) return
    const g = nearbyGeoJSON(latest.current.nearby, latest.current.selected)
    ;(m.getSource('nearby') as GeoJSONSource | undefined)?.setData(g.places)
    ;(m.getSource('rings') as GeoJSONSource | undefined)?.setData(g.rings)
  }
  const nearbyRef = useRef(drawNearby)
  nearbyRef.current = drawNearby

  useEffect(() => {
    if (!el.current) return
    const m = new maplibregl.Map({
      container: el.current,
      style: styleUrl.current,
      center: KOLKATA,
      zoom: 10.6,
      pitch: look.current.threeD ? PITCH : 0,
      bearing: look.current.threeD ? BEARING : 0,
      maxPitch: 70,
      attributionControl: { compact: true, customAttribution: '<a href="https://overturemaps.org" target="_blank" rel="noopener">Overture Maps Foundation</a>' },
    })
    m.setPadding(firstPadding.current)
    // Phones pinch to zoom and twist to turn, so they get only the find-me button, up by the thumb.
    const phone = !matchMedia('(min-width: 60rem)').matches
    // Zoom only: our own compass (a clear N) and 2D/3D button replace MapLibre's two-tone needle.
    if (!phone) m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')
    m.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: false } }), phone ? 'top-right' : 'bottom-right')

    // Runs on the first load and again after every light/dark style swap, which wipes our layers.
    const setup = () => {
      ready.current = false
      const night = look.current.mode === 'night'
      const ink = night ? NIGHT.ink : token('--color-ink')
      const paper = night ? NIGHT.paper : token('--color-paper')
      const surface = night ? NIGHT.surface : token('--color-surface-solid')
      const mark = token('--color-mark')
      const markInk = token('--color-mark-ink')
      const block = night ? NIGHT.block : token('--color-paper-3')
      const dark = night || styleUrl.current === STYLES.dark
      const poi = {
        transport: token('--color-poi-transport'),
        needs: token('--color-poi-needs'),
        health: token('--color-poi-health'),
        leisure: token('--color-poi-leisure'),
      }

      const base = m.getStyle().layers
      fills.current = base.filter((l) => l.type === 'fill' || l.type === 'background').map((l) => l.id)
      m.addSource('satellite', {
        type: 'raster', tiles: [SATELLITE], tileSize: 256, maxzoom: 19,
        attribution: 'Imagery <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a>, Maxar, Earthstar Geographics',
      })
      m.addLayer({ id: 'satellite', type: 'raster', source: 'satellite', layout: { visibility: 'none' } }, base.find((l) => l.type !== 'background')?.id)
      // Buildings from OpenStreetMap, raised to their mapped height (a few storeys where none is mapped).
      m.addLayer({
        id: 'buildings-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 13,
        paint: {
          'fill-extrusion-color': block,
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13, 0, 14.5, ['coalesce', ['get', 'render_height'], 12]],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.9,
        },
      })
      applyLook(m, fills.current, look.current)

      const opts = { pixelRatio: 2, stretchX: [[22, 26]] as [number, number][], stretchY: [[21, 23]] as [number, number][], content: [16, 8, 32, 36] as [number, number, number, number] }
      m.addImage('tag', pill(mark, markInk), opts)
      m.addImage('tag-on', pill(ink, surface), opts)
      m.addImage('tag-group', pill(mark, surface), { ...opts, stretchY: [[16, 28]] as [number, number][], content: [14, 6, 34, 38] as [number, number, number, number] })

      // Walking rings and nearby places for the open listing, under the price tags.
      m.addSource('rings', { type: 'geojson', data: EMPTY_FC })
      m.addLayer({ id: 'rings', type: 'line', source: 'rings', paint: { 'line-color': ink, 'line-opacity': 0.7, 'line-width': 2.2, 'line-dasharray': [2.5, 1.5] } })
      m.addLayer({
        id: 'ring-labels', type: 'symbol', source: 'rings',
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'symbol-spacing': 400 },
        paint: { 'text-color': ink, 'text-halo-color': paper, 'text-halo-width': 1.5 },
      })
      m.addSource('nearby', { type: 'geojson', data: EMPTY_FC })
      m.addLayer({
        id: 'nearby', type: 'circle', source: 'nearby',
        paint: {
          'circle-color': ['match', ['get', 'group'], 'transport', poi.transport, 'needs', poi.needs, 'health', poi.health, poi.leisure],
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 3, 16, 7],
          'circle-stroke-width': 1.5,
          'circle-stroke-color': surface,
        },
      })
      m.addLayer({
        id: 'nearby-labels', type: 'symbol', source: 'nearby', minzoom: 16,
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-optional': true },
        paint: { 'text-color': ink, 'text-halo-color': paper, 'text-halo-width': 1.5 },
      })

      // Wider merging and smaller dots with a thin paper ring: the map reads as a few clear groups, not a carpet.
      // The density glow: every matching place as warm taxi-yellow light, brightest where most are.
      // It carries the overview when zoomed out and fades away as the rent tags take over.
      m.addSource('heat', { type: 'geojson', data: toGeoJSON(latest.current.points) })
      m.addLayer({
        id: 'glow', type: 'heatmap', source: 'heat', maxzoom: 15,
        paint: {
          'heatmap-weight': 1,
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 9, 0.18, 12, 0.45, 14, 1],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 9, 8, 12, 18, 14.5, 30],
          'heatmap-color': dark
            ? ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(255, 190, 0, 0)', 0.1, 'rgba(255, 186, 10, 0.16)', 0.35, 'rgba(255, 196, 30, 0.42)', 0.7, 'rgba(255, 210, 60, 0.66)', 1, 'rgba(255, 228, 120, 0.8)']
            : ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(250, 190, 0, 0)', 0.1, 'rgba(250, 196, 0, 0.12)', 0.4, 'rgba(250, 190, 0, 0.26)', 0.75, 'rgba(245, 178, 0, 0.36)', 1, 'rgba(238, 165, 0, 0.44)'],
          'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 9, 1, 13, 0.8, 15, 0],
        },
      }, 'rings')

      // Area names from our own list (the names the filters use), quiet, under the tags. Tap one to pick it.
      m.addSource('areas', { type: 'geojson', data: AREA_FC })
      m.addLayer({
        id: 'area-names', type: 'symbol', source: 'areas', minzoom: 11.2, maxzoom: 14.5,
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 11.2, 10.5, 14, 13], 'text-letter-spacing': 0.02, 'text-max-width': 8, 'text-padding': 6 },
        paint: { 'text-color': ink, 'text-opacity': 0.62, 'text-halo-color': paper, 'text-halo-width': 1.8 },
      })

      // Groups are rent tags too: the typical rent of the places in them, and how many there are.
      m.addSource('listings', {
        type: 'geojson', data: toGeoJSON(latest.current.points), cluster: true, clusterRadius: 84, clusterMaxZoom: 15,
        clusterProperties: { ln: ['+', ['get', 'ln']] },
      })
      m.addLayer({
        id: 'clusters', type: 'symbol', source: 'listings', filter: ['has', 'point_count'],
        layout: { ...TAG_LAYOUT, 'text-field': CLUSTER_LABEL, 'text-size': 12.5, 'text-line-height': 1, 'icon-image': 'tag-group', 'icon-text-fit-padding': [3, 8, 2, 8], 'symbol-sort-key': ['-', 0, ['get', 'point_count']] },
        paint: { 'text-color': markInk },
      })
      m.addLayer({
        id: 'points', type: 'symbol', source: 'listings', filter: ['!', ['has', 'point_count']],
        layout: { ...TAG_LAYOUT, 'icon-image': 'tag', 'symbol-sort-key': ['get', 'rent'] },
        paint: { 'text-color': markInk },
      })
      // The listing under the pointer in the list, and the one that is open, drawn on top.
      m.addSource('focus', { type: 'geojson', data: toGeoJSON([]) })
      m.addLayer({
        id: 'focus', type: 'symbol', source: 'focus',
        layout: { ...TAG_LAYOUT, 'icon-image': 'tag-on', 'text-size': 14 },
        paint: { 'text-color': paper },
      })
      ready.current = true
      drawRef.current()
      nearbyRef.current()

      // Metro lines in their own colours, with stations, under everything of ours.
      loadPlaces()
        .then((idx) => {
          if (!m.getStyle() || m.getSource('metro')) return
          m.addSource('metro', {
            type: 'geojson',
            data: {
              type: 'FeatureCollection',
              features: idx.lines.map((l) => ({ type: 'Feature', geometry: { type: 'MultiLineString', coordinates: l.segments }, properties: { name: l.name, colour: l.colour } })),
            },
          })
          const stations: GeoJSON.Feature[] = []
          idx.grid.forEach((list) =>
            list.forEach((p) => {
              if (p.cat === 'metro') stations.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, properties: { name: p.name.replace(/\s*\(.*\)$/, '') } })
            }),
          )
          m.addSource('metro-stations', { type: 'geojson', data: { type: 'FeatureCollection', features: stations } })
          const width = (a: number, b: number) => ['interpolate', ['linear'], ['zoom'], 10, a, 15, b] as maplibregl.ExpressionSpecification
          m.addLayer({ id: 'metro-casing', type: 'line', source: 'metro', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': paper, 'line-width': width(3.5, 8) } }, 'rings')
          m.addLayer({ id: 'metro', type: 'line', source: 'metro', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['get', 'colour'], 'line-width': width(2, 5), 'line-opacity': 0.9 } }, 'rings')
          m.addLayer({ id: 'metro-stations', type: 'circle', source: 'metro-stations', minzoom: 11, paint: { 'circle-color': surface, 'circle-radius': width(2.5, 5.5), 'circle-stroke-width': 2, 'circle-stroke-color': ink } }, 'rings')
          m.addLayer({
            id: 'metro-names', type: 'symbol', source: 'metro-stations', minzoom: 13,
            layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 11.5, 'text-offset': [0, 1], 'text-anchor': 'top', 'text-optional': true },
            paint: { 'text-color': ink, 'text-halo-color': paper, 'text-halo-width': 1.6 },
          }, 'rings')
          applyLook(m, fills.current, look.current)
        })
        .catch(() => {
          /* the map still works without metro lines */
        })
    }

    m.on('style.load', setup)
    // Start with the credits folded into their (i) button so they don't cover the map on phones.
    m.once('load', () => el.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'))
    m.on('click', 'clusters', async (e: MapLayerMouseEvent) => {
      const f = e.features![0]
      const src = m.getSource('listings') as GeoJSONSource
      const zoom = await src.getClusterExpansionZoom(f.properties!.cluster_id)
      m.easeTo({ center: (f.geometry as GeoJSON.Point).coordinates as [number, number], zoom, duration: still() ? 0 : 500 })
    })
    for (const layer of ['points', 'focus']) {
      m.on('click', layer, (e: MapLayerMouseEvent) => !pickingRef.current && pick.current?.(e.features![0].properties!.id as string))
    }
    m.on('click', 'area-names', (e: MapLayerMouseEvent) => {
      if (pickingRef.current) return
      // A tag under the finger wins over the name.
      if (m.queryRenderedFeatures(e.point, { layers: ['clusters', 'points', 'focus'].filter((id) => m.getLayer(id)) }).length) return
      pickArea.current?.(e.features![0].properties!.slug as string)
    })
    for (const layer of ['clusters', 'points', 'focus', 'area-names']) {
      m.on('mouseenter', layer, () => (m.getCanvas().style.cursor = 'pointer'))
      m.on('mouseleave', layer, () => (m.getCanvas().style.cursor = ''))
    }
    // The compass needle turns with the map, so N always points to real north.
    const turn = () => {
      const b = m.getBearing()
      if (needle.current) needle.current.style.transform = `rotate(${-b}deg)`
      setTurned(Math.abs(b) > 0.5)
    }
    m.on('rotate', turn)
    m.once('load', turn)
    map.current = m
    const ro = new ResizeObserver(() => m.resize())
    ro.observe(el.current)
    return () => {
      ro.disconnect()
      ready.current = false
      m.remove()
    }
  }, [])

  // Light/dark or Night: swap the basemap; `setup` re-adds our layers in the new colours.
  useEffect(() => {
    const m = map.current
    const want = styleFor(mode, theme)
    if (!m || styleUrl.current === want) {
      // Same basemap (e.g. Street to Satellite): just switch layers. Night's colours need a fresh setup though.
      if (m && ready.current) applyLook(m, fills.current, look.current)
      return
    }
    styleUrl.current = want
    ready.current = false
    m.setStyle(want, { diff: false })
  }, [theme, mode])

  useEffect(() => {
    const m = map.current
    if (!m) return
    const apply = () => {
      const fc = toGeoJSON(points)
      ;(m.getSource('listings') as GeoJSONSource | undefined)?.setData(fc)
      ;(m.getSource('heat') as GeoJSONSource | undefined)?.setData(fc)
    }
    if (ready.current) apply()
    else m.once('idle', apply)
  }, [points])

  useEffect(() => drawRef.current(), [focus, selected])
  useEffect(() => nearbyRef.current(), [nearby, selected])

  // "Show on map" from the card's nearby list: fly there and name it.
  useEffect(() => {
    const m = map.current
    if (!m || !place) return
    m.flyTo({ center: [place.lng, place.lat], zoom: Math.max(m.getZoom(), 16), duration: still() ? 0 : 800 })
    const div = document.createElement('div')
    div.className = 'map-pop'
    const b = document.createElement('strong')
    b.textContent = place.name || LABEL[place.cat]
    const s = document.createElement('span')
    s.textContent = LABEL[place.cat]
    div.append(b, s)
    const pop = new maplibregl.Popup({ closeButton: false, offset: 10 }).setLngLat([place.lng, place.lat]).setDOMContent(div).addTo(m)
    return () => {
      pop.remove()
    }
  }, [place])

  // "My place" stays on the map as a star, so the distances in the list have an obvious origin.
  const mpLat = myPlace?.lat
  const mpLng = myPlace?.lng
  const mpLabel = myPlace?.label
  useEffect(() => {
    const m = map.current
    if (!m || mpLat == null || mpLng == null) return
    const pin = document.createElement('div')
    pin.className = 'my-pin'
    pin.setAttribute('role', 'img')
    pin.setAttribute('aria-label', `My place: ${mpLabel ?? ''}`)
    pin.title = mpLabel ?? 'My place'
    pin.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9L12 2.5Z"/></svg>'
    const mk = new maplibregl.Marker({ element: pin }).setLngLat([mpLng, mpLat]).addTo(m)
    return () => {
      mk.remove()
    }
  }, [mpLat, mpLng, mpLabel])

  useEffect(() => {
    setPickMsg('')
    if (!picking) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPicking(false)
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [picking])

  const confirmSpot = () => {
    const c = map.current?.getCenter()
    if (!c) return
    if (!inCity(c.lat, c.lng)) {
      setPickMsg('That is outside Kolkata. Move the map back over the city.')
      return
    }
    setMyPlace({ label: 'My place', lat: Math.round(c.lat * 1e5) / 1e5, lng: Math.round(c.lng * 1e5) / 1e5 })
    setPicking(false)
  }

  const { left = 0, right = 0, top = 0, bottom = 0 } = padding
  useEffect(() => {
    map.current?.easeTo({ padding: { left, right, top, bottom }, duration: still() ? 0 : 300 })
  }, [left, right, top, bottom])

  useEffect(() => {
    const m = map.current
    if (!m || latest.current.selected) return
    const a = areaBySlug(area)
    const tilt = look.current.threeD ? { pitch: PITCH, bearing: BEARING } : { pitch: 0, bearing: 0 }
    const go = a ? { center: [a.lng, a.lat] as [number, number], zoom: 13.8, ...tilt } : { center: KOLKATA, zoom: 10.6, ...tilt }
    if (still()) m.jumpTo(go)
    else m.flyTo(go)
  }, [area])

  const selLng = selected?.lng
  const selLat = selected?.lat
  useEffect(() => {
    const m = map.current
    if (!m || selLng == null || selLat == null) return
    // Carry the new padding along: on phones the listing sheet rises at the same moment, and
    // the pin must land in the strip of map left above it, not behind it.
    const go = { center: [selLng, selLat] as [number, number], zoom: Math.max(m.getZoom(), 15.2), padding: pad.current }
    if (still()) m.jumpTo(go)
    else m.flyTo({ ...go, duration: 900 })
  }, [selLng, selLat])

  const toggle3D = () => {
    const next = !threeD
    setThreeD(next)
    savePref('krf-map-3d', next)
    const m = map.current
    if (!m) return
    if (ready.current) applyLook(m, fills.current, { ...look.current, threeD: next })
    const tilt = next ? { pitch: PITCH, bearing: BEARING } : { pitch: 0, bearing: 0 }
    if (still()) m.jumpTo(tilt)
    else m.easeTo({ ...tilt, duration: 700 })
  }

  const pickMode = (next: Mode) => {
    setMode(next)
    saveText('krf-map-mode', next)
  }
  const flip = (key: 'glow' | 'names' | 'metro', set: (v: boolean) => void) => () => {
    const next = !look.current[key]
    set(next)
    savePref(`krf-map-${key}`, next)
    const m = map.current
    if (m && ready.current) applyLook(m, fills.current, { ...look.current, [key]: next })
  }

  /** Turn the map so north is up again (the tilt stays as the 3D setting says). */
  const north = () => {
    const m = map.current
    if (!m) return
    if (still()) m.jumpTo({ bearing: 0 })
    else m.easeTo({ bearing: 0, duration: 500 })
  }

  /** Back to the whole city (or the chosen area). */
  const home = () => {
    const m = map.current
    if (!m) return
    const a = areaBySlug(area)
    const tilt = look.current.threeD ? { pitch: PITCH, bearing: BEARING } : { pitch: 0, bearing: 0 }
    const go = a ? { center: [a.lng, a.lat] as [number, number], zoom: 13.8, ...tilt } : { center: KOLKATA, zoom: 10.6, ...tilt }
    if (still()) m.jumpTo(go)
    else m.flyTo(go)
  }

  const toggles = (
    <>
      <label className="switch">
        <input type="checkbox" checked={glow} onChange={flip('glow', setGlow)} />
        <span>Where the places are (glow)</span>
      </label>
      <label className="switch">
        <input type="checkbox" checked={names} onChange={flip('names', setNames)} />
        <span>Area names</span>
      </label>
      <label className="switch">
        <input type="checkbox" checked={metro} onChange={flip('metro', setMetro)} />
        <span>Metro lines</span>
      </label>
      <label className="switch">
        <input type="checkbox" checked={threeD} onChange={toggle3D} />
        <span>3D buildings</span>
      </label>
    </>
  )

  return (
    <div className="map-wrap" data-mode={mode}>
      <div ref={el} className="map" role="region" aria-label="Map of listings" />
      {picking && (
        <>
          <div className="pick-cross" aria-hidden="true" />
          <div className="pick-bar" role="group" aria-label="Pick your place on the map">
            <p className="pick-bar__text">Move the map to your place</p>
            {pickMsg && <p className="form__error small">{pickMsg}</p>}
            <div className="actions">
              <button type="button" className="btn" onClick={confirmSpot}>
                Use this spot
              </button>
              <button type="button" className="btn btn--secondary" onClick={() => setPicking(false)}>
                Cancel
              </button>
            </div>
          </div>
        </>
      )}
      <div className="map-tools" role="group" aria-label="Map style">
        {MODES.map((o) => (
          <button key={o.id} type="button" aria-pressed={mode === o.id} onClick={() => pickMode(o.id)}>
            {o.label}
          </button>
        ))}
        <span className="map-tools__sep" aria-hidden="true" />
        <button type="button" aria-pressed={threeD} onClick={toggle3D}>
          3D
        </button>
      </div>
      <div className="map-layers">
        <button type="button" className="map-layers__btn" aria-expanded={layers} aria-label="Map layers" onClick={() => setLayers((v) => !v)}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="currentColor">
            <path d="m12 3 9.5 5L12 13 2.5 8 12 3Zm0 1.7L5.7 8 12 11.3 18.3 8 12 4.7ZM4.1 11.6l7.9 4.2 7.9-4.2 1.6.8L12 17.5l-9.5-5.1 1.6-.8Zm0 4 7.9 4.2 7.9-4.2 1.6.8L12 21.5l-9.5-5.1 1.6-.8Z" />
          </svg>
        </button>
        <button type="button" className="map-layers__btn" aria-label="Show all of Kolkata again" data-tip="Whole city" onClick={home}>
          <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true" fill="currentColor">
            <path d="M12 3 2 11.5l1 1.2L5 11v10h14V11l2 1.7 1-1.2L12 3Zm5 16.5h-3.5V14h-3v5.5H7V9.7l5-4.3 5 4.3v9.8Z" />
          </svg>
        </button>
        <button
          type="button"
          className="map-layers__btn compass"
          data-turned={turned || undefined}
          aria-label={turned ? 'Turn the map so north is up' : 'North is up'}
          data-tip={turned ? 'Face north' : 'North is up'}
          onClick={north}
        >
          <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
            <g ref={needle} className="compass__needle">
              <path className="compass__n-tip" d="M16 3.5 19.4 16h-6.8L16 3.5Z" />
              <path className="compass__s-tip" d="M16 28.5 12.6 16h6.8L16 28.5Z" />
              <text x="16" y="12.6" textAnchor="middle" className="compass__n">N</text>
            </g>
          </svg>
        </button>
        <button
          type="button"
          className="map-layers__btn view-btn"
          aria-label={threeD ? 'Switch to a flat 2D map' : 'Switch to a tilted 3D map'}
          data-tip={threeD ? 'Flat map' : 'Tilted 3D map'}
          onClick={toggle3D}
        >
          {threeD ? '2D' : '3D'}
        </button>
        {layers && (
          <div className="map-layers__menu" role="group" aria-label="Map layers">
            <div className="seg" role="group" aria-label="Map style">
              {MODES.map((o) => (
                <button key={o.id} type="button" aria-pressed={mode === o.id} onClick={() => pickMode(o.id)}>
                  {o.label}
                </button>
              ))}
            </div>
            {toggles}
          </div>
        )}
      </div>
    </div>
  )
}
