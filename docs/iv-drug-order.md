# IV drug display order

Signed-in editors can open the Y-site management page, edit a drug, and set **ลำดับผลค้นหา**. Smaller integers appear first in search results; equal numbers sort by primary drug name. New drugs default to 1000. For example, 900 appears before 1000.

The order is stored on the primary IV drug, so its aliases inherit the same position. It applies only to autocomplete results, including aliases. Pair selectors and the admin drug list sort alphabetically by primary drug name, including after filtering or refreshing. Selected drug chips, line badges and compatibility pair cards display names alphabetically without changing selection storage or the line-grouping algorithm. It does not change the canonical name or any compatibility result.

The migration initializes Hydrocortisone Sodium Succinate to 900; Hydrocortisone Sodium Phosphate retains the default 1000. All other existing drugs retain 1000. Editors may subsequently change these values. Existing authenticated-only write policies remain unchanged.

The editor validates integer bounds, prevents repeat submission, retains drafts on failure, and checks the returned row before closing. A successful save refreshes the catalog and the admin list. Open pages on other devices must reload to fetch changes.

Verification covers primary names and aliases, alphabetical non-search lists, deterministic search ties, persistence/refresh, invalid inputs, duplicate submission, failed saves, and guest restrictions. The migration test uses a synthetic database and checks name/alias/timestamp and compatibility preservation, defaults, role grants, and the nonnegative constraint.
