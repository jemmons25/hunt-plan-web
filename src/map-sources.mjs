// The agency page that shows each western state's own hunting maps. The outlines HuntPlan draws, their addresses and
// dates are in data/maps/<slug>.json (scripts/fetch-map-layers.py).
export const MAP_SOURCES = {
  alaska: { map: ['https://www.adfg.alaska.gov/index.cfm?adfg=huntingmaps.gmuinfo', 'Game management unit maps'] },
  arizona: { map: ['https://www.azgfd.gov/', 'Arizona Game and Fish Department'] },
  california: { map: ['https://wildlife.ca.gov/Hunting/Deer', 'Deer zone maps'] },
  colorado: { map: ['https://cpw.state.co.us/maps-and-gis', 'Maps and GIS'] },
  montana: { map: ['https://fwp.mt.gov/gis/maps/huntPlanner/', 'Hunt Planner map'] },
  nevada: { map: ['https://www.ndow.org/blog/hunt-unit-boundaries/', 'Hunt unit boundaries'] },
  'new-mexico': { map: ['https://wildlife.dgf.nm.gov/hunting/maps/big-game-unit-maps-pdfs/', 'Game management unit maps'] },
  utah: { map: ['https://wildlife.utah.gov/maps', 'Hunt tables, maps and boundaries'] },
  washington: { map: ['https://wdfw.wa.gov/hunting/locations', 'Places to go hunting'] },
  wyoming: { map: ['https://wgfd.wyo.gov/HuntPlanner', 'Hunt Planner'] },
};
