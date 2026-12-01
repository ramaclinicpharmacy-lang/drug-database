# Nutrient display groups

In the medical nutrition comparison, signed-in editors can open **ตั้งค่าลำดับสารอาหาร**, drag a nutrient within or between groups, or use its group selector, then save. Empty groups remain visible as drop targets, including while searching. Closing and reopening without saving discards the draft.

Four large destination panels stay above the scrolling nutrient list, including during searches. Drop onto a panel to append the nutrient to that group; the panel highlights during drag-over and shows the total draft item count. These panels remain visible while the list scrolls on desktop and mobile. Moving still requires saving to persist.

The saved group applies to that exact nutrient key across every compared product. Names containing different units remain distinct. Moving a ranking item changes presentation without immediately rewriting `enteral_nutrients` records. Label quantities, units, and `base_kcal` remain unchanged.

All nutrient-name inputs in the per-product editor suggest the complete catalog across groups, including names that exist only in saved ranking settings. Opening the editor places existing entries in their configured groups. When saving that product, names are routed to their configured group regardless of the section where they were entered. Without an explicit group override, known names use the shared source-group catalog; a genuinely new name stays in the section where it was added. The one-product upsert stores these groups together with the original label strings and kcal basis. Duplicate names across groups block saving rather than silently overwrite a value. Conflicting duplicate source entries remain visible in the editor for correction.

`nutrient_ranking.category_key` is nullable and restricted to `macros`, `vitamins`, `minerals`, or `specials`. Existing rows keep their ranks and start without a category override. Where a key appears under different source groups across products, the comparison uses one consistent group (source precedence: macros, vitamins, minerals, specials) until an editor chooses another. Each product's value is read from its original group. If the same key has conflicting values in multiple groups of one product, display a warning rather than select or add those values.

Saving uses one bulk upsert and confirms the returned keys, ranks and groups before publishing local state. A failed or unconfirmed save keeps the dialog draft for retry; repeated clicks cannot send duplicate requests. Existing database access policies remain in effect.

Deploy the additive `nutrient_display_category` migration before the page. An older page continues to work with the nullable column. The migration does not reclassify existing clinical data. Editors must review label values and units separately; moving a row does not convert units or validate quantities.

Validation: browser coverage includes real cross-group dragging, empty groups, group selectors, save/reload, original values and kcal scaling, cancel, filtered destinations, failure/retry, duplicate submission protection, read-only users, hostile keys and conflicting duplicates. A synthetic PostgreSQL test checks legacy rank preservation, category constraints, atomic failure, public reads and authenticated writes.
