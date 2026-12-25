// The app record fields the planning tools read (engine/tools/*.js and the app functions they call in
// engine/oregon.js / engine/idaho.js). A tool record is HuntYear.details cut to these fields: same values, nothing
// added, nothing estimated. tests/tools.test.mjs checks that every tool gives identical results on tool records and on
// full records, for every hunt of every state.
//
// For the API (owner: functions/ + build.mjs emitData): GET /api/hunts?state=&year=&view=tools, when the state is
// "included", should return each hunt as { id, huntCode, details: toolRecord(fullDetails) } for EVERY hunt the app
// holds (also shownInApp:false lines), in the app order. Most fields are paid; never send them to a locked user.
export const TOOL_RECORD_FIELDS = Object.freeze(["_isPremiumHunt", "accessNotes", "areaChangedFor2027", "bagLimit", "boundaryDescription", "closedToNonresidents", "currentDrawLevel", "deerHerdRangeName", "description", "drawHistory", "drawNotes", "drawOddsPrintedPct2026", "drawnPctWorkedOut2026", "elkZone", "firstChoiceApplicants", "firstChoiceApplicants2025", "firstChoiceApplicants2026", "huntArea", "huntName", "huntNumber", "huntableLandPercent", "huntableLandText", "isGeneral", "isNew", "isYouth", "legacyHunts", "modelTargetPoints", "modeledDrawOddsByPoint", "modeledMaxApplicantPoint", "modeledPreferenceTags", "modeledRandomOddsPct", "modeledRandomPoolApplicants", "modeledRandomTags", "noOddsAgencyDetail", "noOddsReason", "nonResidentFirstChoiceApplicants2026", "nonResidentFirstChoiceDrawn2026", "nonResidentGeneralDraw2026", "nonResidentTags2026", "nonResidentTags2027", "nonresidentRandomOddsPctApprox", "officialDescriptionPreview", "pointDrawRows", "pointKey", "pointValueLabel", "projected2027ByResidency", "publicLandPercent", "publicLandText", "residentFirstChoiceApplicants2026", "residentFirstChoiceDrawn2026", "restrictionNotes", "seasonDates", "seasonDatesText", "seasonEnd", "seasonStart", "secondChoiceApplicants2025", "secondChoiceApplicants2026", "secondChoiceDrawOdds2026", "secondChoiceDrawn2026", "secondChoiceLabel", "secondChoiceNotes", "secondChoiceStatus", "secondDrawing2026", "series", "shownInApp", "species", "state", "successRate", "tags", "tagsAuthorized", "tagsAuthorized2026", "tagsAuthorized2027", "tagsIssued2026", "tagsIssued2026Label", "targetPoints", "targetPointsLabel", "tmaAreaNames", "totalFirstChoiceApplicants", "travelManagementArea", "unitName", "unitNumber", "weaponType", "wmuNumber"]);

const FIELD_SET = new Set(TOOL_RECORD_FIELDS);

/** HuntYear.details → the tool record (only TOOL_RECORD_FIELDS that are present). null for a non-object. */
export function toolRecord(details) {
  if (!details || typeof details !== "object") return null;
  const out = {};
  for (const k of Object.keys(details)) if (FIELD_SET.has(k)) out[k] = details[k];
  return out;
}
