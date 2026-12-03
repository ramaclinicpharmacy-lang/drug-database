# IV search CSV reports

Sign in with an editor account, open **จัดการข้อมูล → สถิติการค้นหา**, and use the period selector above the pair table. Presets are rolling 24-hour/day windows; **กำหนดวันเริ่ม–สิ้นสุด** includes both calendar dates in Asia/Bangkok (UTC+7). The chart retains its separate period selector.

Three buttons download fresh UTF-8 CSV files with a BOM for Thai text in Excel:

- **CSV คู่ยาเรียงความถี่**: every distinct unordered pair, frequency descending with alphabetical ties, current database presence and Y-Site/Admixture codes. The missing-data checkbox applies to this file. Exports are not restricted to the on-screen top 50.
- **CSV ความถี่รายยา**: each drug and the number of searches that selected it, frequency descending.
- **CSV รายการที่เลือกแต่ละครั้ง**: one row per search, including event ID, Thai timestamp, selected-drug count and one column per selected drug, latest first. Selection order is retained.

Each event counts a drug or an unordered pair at most once. Multi-drug selections contribute every pair combination. Empty/non-string selections are excluded and counted in the status notice. Valid single-drug history contributes to drug/history files but not pair counts. All files include explicit UTC+7 start/end bounds (end exclusive); filenames identify the chosen period.

The loader applies time bounds on the server, captures the highest eligible ID and paginates by increasing ID through every API page. Short API pages are not treated as the end. Errors, unsafe/unordered IDs or malformed pages abort the download instead of emitting partial reports. CSV cells quote delimiters/newlines and neutralize formula prefixes in text values. The page verifies a non-anonymous account, blocks duplicate exports and cancels export after an access-state change. Existing database RLS/read permissions are not changed; exports add no database writes or new data-access boundary.

Unit tests cover Thai date boundaries, reverse/invalid dates, counts, pair symmetry, duplicate selections, separator-containing names, history shape, exports beyond 50 ranks, Unicode/CSV escaping/formulas, 1,205-row capped pagination and late-page failures. Browser tests download all three CSV types, verify BOM/Thai text and range/missing-only behavior, and cover invalid periods, partial-read failures, duplicate submissions and guest denial. Existing IV access/search/editor regressions remain covered.
