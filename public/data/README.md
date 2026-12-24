# Classification Data Files

Static classification preset tables served from `public/data/`.

## Uniclass 2015

- **Source:** buildingSMART Data Dictionary (bSDD) API (`https://api.bsdd.buildingsmart.org/api/Dictionary/v1/Classes`)
- **Dictionary URI:** `https://identifier.buildingsmart.org/uri/nbs/uniclass2015/1`
- **Dictionary owner / attribution:** NBS (Uniclass 2015 is published by NBS). Class codes and names are reproduced unmodified from bSDD.
- **Version:** bSDD dictionary version `1`, released `2024-08-16` (`lastUpdatedUtc: 2024-08-16T11:04:04Z`), 14,328 total classes across 12 tables. Uniclass 2015 does not include a Materials table.
- **Licence:** [Creative Commons Attribution-NoDerivatives 4.0 International (CC BY-ND 4.0)](https://creativecommons.org/licenses/by-nd/4.0/) (see also the [bSDD licence terms](https://technical.buildingsmart.org/services/bsdd/license/)). Do not modify class codes or names in these files.

### Table files

Each table file omits the single bare table-root row (for example `"Ss"`) to match the structure of the bundled `uniclass_pr.json`.

| File | Table | Name | Entries | Source notes |
| --- | --- | --- | ---: | --- |
| `uniclass_ss.json` | `Ss` | Systems | 2,271 | bSDD (`Ss Systems - 30 July 2020 - v1.19`, 2,272 incl. root) |
| `uniclass_ef.json` | `EF` | Elements/functions | 80 | bSDD (`EF Elements/ functions - 31 July 2019 - v1.6`, 81 incl. root) |
| `uniclass_pr.json` | `Pr` | Products | 7,891 | Previously bundled file (v1.11, retained as-is; bSDD has 7,547 incl. root) |
| `uniclass_ac.json` | `Ac` | Activities | 918 | bSDD (`Ac Activities - 30 July 2020 - v1.12`, 919 incl. root) |
| `uniclass_co.json` | `Co` | Complexes | 382 | bSDD (`Co Complexes - 30 July 2020 - v1.11`, 383 incl. root) |
| `uniclass_en.json` | `En` | Entities | 472 | bSDD (`En Entities - 30 July 2020 - v1.17`, 473 incl. root) |
| `uniclass_fi.json` | `FI` | Form of information | 94 | bSDD (`FI Form of information - 04 February 2020 - v1.3`, 95 incl. root) |
| `uniclass_pm.json` | `PM` | Project management | 534 | bSDD (`PM Project Management - 30 July 2020 - v1.9`, 535 incl. root) |
| `uniclass_ro.json` | `Ro` | Roles | 224 | bSDD (`Ro Roles - 30 July 2020 - v1.3`, 225 incl. root) |
| `uniclass_sl.json` | `SL` | Spaces/locations | 857 | bSDD (`SL Spaces/ locations - 30 July 2020 - v1.17`, 858 incl. root) |
| `uniclass_te.json` | `TE` | Tools and equipment | 809 | bSDD (`TE Tools and Equipment - 04 February 2020 - v1.7`, 810 incl. root) |
| `uniclass_zz.json` | `Zz` | CAD | 129 | bSDD (`Zz CAD - 31 July 2019 - v1.0`, 130 incl. root) |

### Regenerating

```bash
python3 scripts/fetch_uniclass_tables.py
```

Pass `--input-dir <dir>` to regenerate from previously downloaded bSDD `<offset>.json` page files without network access. The script validates `classesTotalCount`, page offsets, uniqueness, and table prefixes, and exits with an error on any partial or inconsistent download.
