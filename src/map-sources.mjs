// The agencies' own unit boundary layers for the western states, as listed in the app repo's source records
// (state-data/<st>/sources/source_record.json, read 2026-12-23), and the agency page that shows its map.
// A state is drawn only when data/maps/<slug>.json exists. perSpecies: each animal has its own areas under the same numbers.
export const MAP_SOURCES = {
  alaska: { layers: ['AK Game Mgmt Units (effective July 1, 2025)'], map: ['https://www.adfg.alaska.gov/index.cfm?adfg=huntingmaps.gmuinfo', 'Game management unit maps'] },
  arizona: { layers: ['Game Management Units'], map: ['https://www.azgfd.gov/', 'Arizona Game and Fish Department'] },
  california: { layers: ['Deer Hunt Zones (ds342)', 'Elk Hunt Zones (ds786)', 'Pronghorn Antelope Hunt Zones (ds787)', 'Bighorn Sheep Hunt Zones (ds784)'], map: ['https://wildlife.ca.gov/Hunting/Deer', 'Deer zone maps'] },
  colorado: { layers: ['Game Management Unit Boundaries: Big Game', 'Bighorn Sheep', 'Mountain Goat'], map: ['https://cpw.state.co.us/maps-and-gis', 'Maps and GIS'] },
  montana: { layers: ['Deer Elk Lion Hunting Districts', 'Antelope', 'Moose', 'Bighorn Sheep', 'Mountain Goat', 'Bison'], perSpecies: true, map: ['https://fwp.mt.gov/gis/maps/huntPlanner/', 'Hunt Planner map'] },
  nevada: { layers: ['NDOW Hunt Units'], map: ['https://www.ndow.org/blog/hunt-unit-boundaries/', 'Hunt unit boundaries'] },
  'new-mexico': { layers: ['New Mexico GMU, Shapefile (October 2017)'], map: ['https://wildlife.dgf.nm.gov/hunting/maps/big-game-unit-maps-pdfs/', 'Game management unit maps'] },
  utah: { layers: ['Hunt boundaries (Hunt Planner layer)'], map: ['https://wildlife.utah.gov/maps', 'Hunt tables, maps and boundaries'] },
  washington: { layers: ['Game Management Units'], map: ['https://wdfw.wa.gov/hunting/locations', 'Places to go hunting'] },
  wyoming: { layers: ['Hunt areas, one layer each for antelope, deer, elk, moose, bighorn sheep, mountain goat and bison'], perSpecies: true, map: ['https://wgfd.wyo.gov/HuntPlanner', 'Hunt Planner'] },
};
