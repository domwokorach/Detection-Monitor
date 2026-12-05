import { forwardRef, useImperativeHandle, type ReactNode } from 'react'
import { vi } from 'vitest'

/**
 * Stand-in for `react-map-gl/maplibre`. MapLibre needs WebGL, which jsdom does not provide, so this replaces only that
 * third-party rendering boundary: our own components (UKRiskMap, layers, panels) run unmodified against it.
 * Tests drive the map through `mapControl.props` (the callbacks UKRiskMap registered) and assert on `mapControl.map` calls.
 */
export const mapControl = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  props: null as any,
  zoom: 5,
  map: {
    fitBounds: vi.fn(), flyTo: vi.fn(), easeTo: vi.fn(), zoomIn: vi.fn(), zoomOut: vi.fn(),
    getZoom: () => mapControl.zoom,
    getSource: vi.fn(() => ({ getClusterExpansionZoom: vi.fn(async () => 8) })),
  },
  reset() { this.props = null; this.zoom = 5; Object.values(this.map).forEach(f => 'mockClear' in f && (f as ReturnType<typeof vi.fn>).mockClear()) },
}

const MapGL = forwardRef<unknown, { children?: ReactNode; interactiveLayerIds?: string[]; cursor?: string }>(function MapGL(props, ref) {
  mapControl.props = props
  useImperativeHandle(ref, () => mapControl.map)
  return <div data-testid="map" data-cursor={props.cursor} data-interactive={props.interactiveLayerIds?.join(',')}>{props.children}</div>
})

export const mapGLModule = {
  default: MapGL,
  Source: ({ id, data, children }: { id: string; data?: { features?: unknown[] }; children?: ReactNode }) => <div data-source={id} data-features={data?.features?.length ?? 'geometry'}>{children}</div>,
  Layer: ({ id, filter, beforeId }: { id: string; filter?: unknown; beforeId?: string }) => <i data-layer={id} data-filter={JSON.stringify(filter ?? null)} data-before={beforeId} />,
  AttributionControl: ({ customAttribution }: { customAttribution?: string }) => <small data-testid="attribution">{customAttribution}</small>,
}
