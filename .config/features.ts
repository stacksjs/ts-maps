import type { NavItem } from '@stacksjs/bunpress'

/**
 * The Features mega menu and its sidebar group. Every entry is a page in
 * docs/features/, grouped as the menu shows them.
 */
export const featuresNav: NavItem = {
  text: 'Features',
  link: '/features/',
  activeMatch: '^/features/',
  columns: 4,
  footer: {
    note: 'Zero dependencies. No key required.',
    text: 'See every feature →',
    link: '/features/',
  },
  items: [
    {
      text: 'Maps & styling',
      items: [
        {
          text: 'Vector basemaps',
          link: '/features/basemaps',
          description: 'Light and dark basemaps from any OpenMapTiles source, no key.',
          icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/></svg>',
        },
        {
          text: 'Style spec & expressions',
          link: '/features/style-spec',
          description: 'Mapbox GL style spec sources, layers and data-driven expressions.',
          icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 3 8l9 5 9-5-9-5z"/><path d="m3 13 9 5 9-5"/></svg>',
        },
        {
          text: 'Labels & symbols',
          link: '/features/labels',
          description: 'Collision-aware labels that stay upright as the map turns.',
          icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V5h16v2"/><path d="M12 5v14"/><path d="M9 19h6"/></svg>',
        },
        {
          text: 'Data visualization',
          link: '/features/data-visualization',
          description: 'Heatmaps, clusters, choropleths and 3D prisms.',
          icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
        },
      ],
    },
    {
      text: '3D & camera',
      items: [
        {
          text: '3D buildings & landmarks',
          link: '/features/3d',
          description: 'Extruded buildings, glTF landmarks and trees in WebGL.',
          icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V8l5-3v16"/><path d="M10 21V11l9-3v13"/><path d="M14 13h2M14 17h2"/></svg>',
        },
        {
          text: 'Globe projection',
          link: '/features/globe',
          description: 'A WebGL globe that unrolls into the flat map as you zoom.',
          icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
        },
        {
          text: 'Terrain, fog & sky',
          link: '/features/terrain',
          description: 'Real elevation, hillshading, fog and a sky at the horizon.',
          icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m3 20 6-10 4 6 3-4 5 8H3z"/><circle cx="17" cy="6" r="2"/></svg>',
        },
        {
          text: 'Camera & gestures',
          link: '/features/camera',
          description: 'Fractional zoom, rotation, tilt to 85° and cinematic flights.',
          icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 10l5-3v10l-5-3"/><rect x="3" y="6" width="12" height="12" rx="2"/></svg>',
        },
      ],
    },
    {
      text: 'Location services',
      items: [
        {
          text: 'Search & autocomplete',
          link: '/features/search',
          description: 'Search as you type, place cards and Find Nearby.',
          icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
        },
        {
          text: 'Directions & navigation',
          link: '/features/directions',
          description: 'Routes, isochrones, matrices and full turn-by-turn.',
          icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 3 21l9-5 9 5-9-19z"/></svg>',
        },
        {
          text: 'Map types & traffic',
          link: '/features/map-types',
          description: 'Explore, Driving, Transit, Satellite and live traffic.',
          icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/></svg>',
        },
        {
          text: 'Indoor maps',
          link: '/features/indoor',
          description: 'IMDF venues, a floor at a time, searchable by name.',
          icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18M5 21V4h14v17"/><path d="M9 8h2M13 8h2M9 12h2M13 12h2M10 21v-4h4v4"/></svg>',
        },
        {
          text: 'Look Around',
          link: '/features/look-around',
          description: 'Street-level imagery to look around and walk through.',
          icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
        },
      ],
    },
    {
      text: 'Platform',
      items: [
        {
          text: 'Offline maps',
          link: '/features/offline',
          description: 'Download an area; map, search and directions keep working.',
          icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 21h16"/></svg>',
        },
        {
          text: 'Self-hosted tiles',
          link: '/features/self-hosting',
          description: 'PMTiles in place, or your own tile server on Bun or Workers.',
          icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><path d="M7 7h.01M7 17h.01"/></svg>',
        },
        {
          text: 'Framework bindings',
          link: '/features/frameworks',
          description: 'React, Vue, Svelte, Solid, Nuxt, React Native and stx.',
          icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 2 7l10 5 10-5-10-5z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/></svg>',
        },
        {
          text: 'Localization',
          link: '/features/localization',
          description: 'One locale for every control, voice and instruction.',
          icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h8M8 3v2M5 11s3-1 5-6M6 7c1 2 3 4 6 5"/><path d="m13 21 4-10 4 10M14.5 18h5"/></svg>',
        },
        {
          text: 'Territory games',
          link: '/features/territory',
          description: 'Claim the ground you run around, for location games.',
          icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18c2-6 5-11 9-12 4-1 7 2 6 6-1 5-7 6-10 7-2 .5-4 0-5-1z"/><circle cx="4" cy="18" r="1.5"/></svg>',
        },
      ],
    },
  ],
}

export const featuresSidebar: Array<{ text: string, link: string }> = [
  {
    text: 'All features',
    link: '/features/',
  },
  {
    text: 'Vector basemaps',
    link: '/features/basemaps',
  },
  {
    text: 'Style spec & expressions',
    link: '/features/style-spec',
  },
  {
    text: 'Labels & symbols',
    link: '/features/labels',
  },
  {
    text: 'Data visualization',
    link: '/features/data-visualization',
  },
  {
    text: '3D buildings & landmarks',
    link: '/features/3d',
  },
  {
    text: 'Globe projection',
    link: '/features/globe',
  },
  {
    text: 'Terrain, fog & sky',
    link: '/features/terrain',
  },
  {
    text: 'Camera & gestures',
    link: '/features/camera',
  },
  {
    text: 'Search & autocomplete',
    link: '/features/search',
  },
  {
    text: 'Directions & navigation',
    link: '/features/directions',
  },
  {
    text: 'Map types & traffic',
    link: '/features/map-types',
  },
  {
    text: 'Indoor maps',
    link: '/features/indoor',
  },
  {
    text: 'Look Around',
    link: '/features/look-around',
  },
  {
    text: 'Offline maps',
    link: '/features/offline',
  },
  {
    text: 'Self-hosted tiles',
    link: '/features/self-hosting',
  },
  {
    text: 'Framework bindings',
    link: '/features/frameworks',
  },
  {
    text: 'Localization',
    link: '/features/localization',
  },
  {
    text: 'Territory games',
    link: '/features/territory',
  },
]
