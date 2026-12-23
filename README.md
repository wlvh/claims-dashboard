# Claims dashboard

A local, single-file review tool for monthly and quarterly claims reporting. It reads Excel snapshots in the browser and builds six report sections, including drill-through to the underlying worksheet rows. The example data are generated and fictional.

## 直接使用

1. 下载 [claims-dashboard.html](./claims-dashboard.html)，用新版 Edge 或 Chrome 打开。每次打开或刷新都会显示 **No data loaded**。空白报表中缺失值显示为「—」，导入后原表中的数值 0 会保留。
2. 点击 **Import Excel**，一次选择一至三份已刷新并保存的 Excel 文件。也可拖入文件。程序按工作表和列名识别来源，文件名可以变化。
3. 核对文件名、报告月和跳过行提示。新导入的国家补充表默认启用，点击 **Apply sources** 即可。若本次不使用补充表，可取消勾选 **Use country supplement**。只追加其他来源时会保留这一选择。
4. 选择国家、月报或季报、渠道。页面上方列出文件名、工作表和数值列。数字旁的 **P** 代表渠道主表，**S** 代表国家补充表，**M** 代表大额变动表。点击数字、排名中的被保险人或图中的月份查看 Excel 单元格和原始行。点击变化率可核对两期数据和公式。切换到 **Large movements** 可比较报告门槛和 Excel 门槛。
5. 每节的文字说明保存在当前标签页内。刷新、关闭窗口、替换或清空报表前，用 **Report notes → Download notes** 保存。下次可加载同一份 JSON。使用 **Export report → Print / Save PDF** 输出整份报告。PDF 会保留来源标记和文件名。
6. 如需逐份核对，选择 **Data sources → Clear report** 清空所有工作簿和备注，再导入下一份文件。

**如何核对同比和 Gross**

- `Prior YTD` 取本次导出中截至去年同月的累计值。点击琥珀色 `Subtotal`，可查看哪些国家缺行和哪些原始行构成了小计。两期覆盖范围不一致时，变化率留空。
- 点击带下划线的横线可以查看缺数原因。补充表可能含模拟值，分发前请核对标有 **S** 的数字。选择单个渠道时，国家级补充值不会混入渠道数据。
- 概览和业务线按 `Incurred Movements` 取值。大额变动明细、图表和排名使用 `Incurred Movement` 原始正负金额，统一标为 Gross。绝对值只用于逐行判断金额门槛。

页面无需安装、无服务器且不向外发送工作簿。工作簿、带客户名的打印件与说明文件可能含敏感信息，请按组织要求保管。请勿提交原始工作簿、照片、笔记或真实报告。公开代码仅附带合成数据生成器。

## Source contract

Open the downloaded HTML locally. A GitHub code preview will only show the source. Use unencrypted XLSX snapshots with saved cell values. The reader does not recalculate formulas, run macros, refresh network connections or use pivot caches. Filtered-out worksheet rows are still read. Limits per file are 32 MiB compressed input, 48 MiB of selected worksheet XML and shared strings, first 50 rows for header detection and first 256 columns for imported cells.

| Source | Sheet | Fields |
| --- | --- | --- |
| Portfolio | Export | Type of Claim, Bu-Region Country, Claim Processing Channel Description, Period_Definition, All_Metrics |
| Country supplement | Export | Type of Claim, Bu-Region Country, Period_Definition, All Metrics |
| Large movements | Extract | Movement Month (YYYYMM), Incurred Movement (signed USD), UW Group, Bu-Region Country, Bulk/Bordereaux Indicator |

Power BI qualified labels such as `Portfolio Sorting Table[Type of Claim]` and `[All_Metrics]` are supported. Optional movement fields include Insured, Claim Number, Pol UW Yr, UW Unit, EDI Grp Descr, Lead Follow, TPA Handled Indicator and PLOB. These fields support ranking and review. A missing grouping key keeps its record separate. `Export Details` and the applied-filters footer may contain the report month. When metadata are missing, check the proposed month manually. The newest movement is only a suggestion. Only one portfolio snapshot is displayed at a time.

The standalone HTML starts with an empty report and contains no sample data. A selection takes effect only after **Apply sources**. Reload or choose **Data sources → Clear report** to reset all in-memory workbooks and notes.

Adding a missing type extends the current report. Replacing an existing type starts a fresh selection, so the prior month's workbooks cannot carry over accidentally. A failed import leaves the applied report unchanged. Conflicting duplicate metric keys and different known portfolio months are rejected. Identical repeated metrics are counted once. Movement records are never deduplicated by claim number.

## Reading the report

- **Sources.** Figures carry a **P** (portfolio extract), **S** (country supplement) or **M** (large movements) badge. Match the badge to the workbook name, worksheet and value column above the report. Select a figure for its Excel cell addresses or a change for the formula and both sets of inputs. The PDF includes source badges and workbook names.
- **Portfolio.** Channel sums have priority for allowed additive measures. The country supplement is a separate source and never added to the channel export. Newly imported supplements are enabled by default. Switching the supplement off is respected when adding another source. **!** flags an incomplete channel population or a discrepancy between sources. Click to inspect source rows. The country population is the set of countries in the active portfolio exports. Channel selections use the primary export only. An incomplete additive measure displays an available-country subtotal with coverage. Click it to see which countries have no usable rows. No percentage change is calculated from a subtotal. An explicit zero remains a reported value.
- **Technical and operational measures.** Rates and average costs or durations require a direct value at the requested scope. To see a rate choose one country and one channel, or choose one country with all channels and a supplied country value. A dash can mean missing data, incompatible coverage, or an undefined comparison. Percentage changes use the absolute comparator as denominator. Rate differences are in percentage points. Colour indicates direction only.
- **Periods.** Current YTD compares with the same snapshot’s Prior YTD rows. The two headings show the reporting month and the corresponding month one year earlier. Current QTD compares with Prior 4 Qtr Avg, and Current Month with Prior 12 Month Avg. These are supplied averages. The previous quarter in watchlist transitions stays empty until an actual comparison source is available.
- **Financial movements.** The bridge uses portfolio and supplementary metrics. Independent partitions are compared to YTD Gross incurred amounts. Net and Treaty remains a separate measure. Top five uses the movement extract with a default per-row million-dollar filter and the selected reporting period. Select movement, claim, insured, or insured plus underwriting year, unit and country. Filter rows before summing within each group, then rank positive and negative groups separately. Ties follow worksheet order.
- **Business lines.** The optional portfolio dimension `LoB` or `Line of Business` supplies line-level open, new, closing and `Incurred Movements` (Gross). The legacy label `Gross Incurred Movements` is a fallback when no standard row matches the selection. With no such dimension the report displays a limitation and shows only selected movements by UW group in a separate table. Those rows cannot establish total portfolio volumes.
- **Movement charts.** Gross uses the signed sum of `Incurred Movement` in USD, including reductions. The Absolute Movement column is never used as a reported amount. Positive rows are adverse and negative rows favourable. A zero row counts in neither direction. The 1m and 5m formulas use `abs(amount) > 999999.999999` and `abs(amount) > 4999999.9999` respectively, before rounding. Report mode uses the 1m rule for Property, Casualty, IFL and Cyber, and at least 500,000 for Motor, Marine, Aerospace and Specialty. Excel mode removes the second minimum. Bulk is excluded by default. Portfolio channel filters do not apply to movements. EDI, lead/follow, TPA and Bulk controls are shared across movement sections.

Before operational sign-off confirm the extract's lower bound, the intended Top 5 grouping and period, the role of supplemental data, and the availability of full business-line and prior-quarter measures. No currency conversion or region mapping is inferred. The project was built from example layouts and has not been reconciled against production files.

## Develop and verify

Use Node.js 22 or 24 and npm. The checked-in HTML is built from `src/`. To work on the application, run the following commands from the repository root.

```sh
npm ci
npm run build
npm run samples
npx playwright install chromium
npm test
```

`npm run samples` writes three deterministic, fictional workbooks into `samples/`. To use a preinstalled Chromium, supply its executable through `CHROMIUM_PATH` instead of downloading a browser. Tests that need Chromium are marked as skipped when no browser is available. `npm test` rebuilds the single-file app and tests its file-based workflow with networking offline.

The browser smoke test imports all three generated workbooks and checks a French demo open balance of 47,500 and a five-row Property drill-through. These checks validate the implementation against controlled fixtures. For production acceptance, reconcile a selected month, group, filters, row count, directions and unrounded signed total with the approved report.
