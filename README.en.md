# iClaim (formerly BaoZhang) · Android and Windows

English | [中文](README.md)

An offline receipt organiser for expense claims: photograph or import receipts → read them on the device → check them yourself → manage them on a calendar → export a combined PDF and an Excel summary for one expense type. The interface switches between Chinese and British English, and the currency can be pounds (GBP), euros (EUR) or Chinese yuan (CNY). Data stays on your device: no account, no server, no cloud sync, and the phone and the computer are independent of each other.

**See the [user guide](docs/user-guide.en.md)** for installing, settings, adding and checking receipts, the calendar and trip countries, allowances, exporting and backups.

## Download

**[Download the latest release →](https://github.com/Asherdeng138/ExpenseClaims/releases/latest)** (no sign-in needed)

Current version: **Android 1.0.0 / Windows 1.0.0** (2026-12-29)

| Platform | File | Notes |
| --- | --- | --- |
| Android | [BaoZhang-1.0.0.apk](https://github.com/Asherdeng138/ExpenseClaims/releases/download/v1.0.0/BaoZhang-1.0.0.apk) | Android 8.0 or later. Signed with the same key as earlier versions: **install over the old version, don't uninstall it** (uninstalling deletes the receipts on your phone). |
| Windows | [BaoZhang-Desktop-1.0.0.zip](https://github.com/Asherdeng138/ExpenseClaims/releases/download/v1.0.0/BaoZhang-Desktop-1.0.0.zip) (**recommended**) | Windows 10/11, 64-bit. Extract the whole ZIP, then run `iClaim.exe` inside it. Uses your existing data folder. |
| Windows | [BaoZhang-Desktop-Setup-1.0.0.exe](https://github.com/Asherdeng138/ExpenseClaims/releases/download/v1.0.0/BaoZhang-Desktop-Setup-1.0.0.exe) | Installer: current user only, no administrator rights, Start menu and desktop shortcuts. Uninstalling keeps your receipts. |

From Windows 0.4.0 the portable EXE is no longer provided: each time it started it silently unpacked about 600 MB with no window for a long time, and browsers and Windows Security often blocked it.

The release page lists the SHA-256 of every file; check a download with `Get-FileHash <file> -Algorithm SHA256`. Back up from the app's settings before upgrading. The Windows app has no trusted code-signing certificate, so you may see "isn't commonly downloaded" in the browser or "Windows protected your PC / Unknown publisher" when running it. These are reputation prompts: once the hash matches, keep the file or click "More info → Run anyway". If Defender reports a *threat* and quarantines the file, don't restore it or turn off protection; send the threat name and hash to the author. See [Windows download and verification](docs/windows-download.en.md).

### What happens to my receipts when I upgrade?

- **Upgrading the computer app on the same computer: nothing to sync.** Receipts are kept in `%APPDATA%\baozhang-desktop`, not in the program folder, and the old portable EXE, the ZIP and the installer all read that folder. Close the old version, open the new one, and your receipts are there. Don't delete that folder.
- **Upgrading the phone app: install over the old version**; don't uninstall it first.
- **New computer**: "Back up all receipts" on the old one → "Restore a desktop backup" on the new one.
- **The phone and the computer don't sync**, and their backups can't be restored on each other.

See [User guide · Upgrading, changing devices and backups](docs/user-guide.en.md#9-upgrading-changing-devices-and-backups).

### What’s new in 1.0.0?

**Faster offline scanning on Android and Windows.** Android reads the whole receipt with a lightweight model, then takes a closer look at lines it is less sure about. Windows uses multiple CPU cores. You can check the date, amount paid and merchant before saving. Dates without a year appear as suggestions only.

- **Split a PDF into several receipts.** Preview each page, join neighbouring pages or keep the whole file. Your page groups survive a restart. On Windows you can skip a PDF during import and keep the rest of the batch.
- **Chinese yuan and Chinese receipts.** Read Chinese till receipts, VAT invoices, train tickets and dates. Trips to China show a running total in yuan. Exports keep totals separate for each currency. There is no exchange rate conversion.
- **Merchant shortcuts by country.** Add or remove merchants for each destination. On Android, changing the country for one receipt in a PDF no longer affects the next receipt.
- **Clearer English interface.** Settings and scan progress use English throughout. Android shows the full month and year at larger text sizes.

Data formats are unchanged on both platforms, so your receipts, calendar and settings carry over when you install over the old version. See the [changelog](docs/CHANGELOG.md) (Chinese) for full details.

## Features

- **Language and currency**: switch in settings; kept after a restart (phone: settings button at the top right; computer: "Settings" at the bottom left). Each receipt keeps its own currency and nothing is converted. Changing the currency doesn't change saved receipts, and you can change one receipt's currency while editing it. Totals are shown per currency.
- **Five expense types**: Local travel (Tube), Long-distance travel, Travel subsistence, Office supplies, Client entertainment.
- **Offline scanning**: the PP-OCRv6 engine reads the date, total paid and merchant on the device (Android also uses ML Kit; Windows falls back to Tesseract). Uncertain fields are left blank with tappable suggestions, and your own edits are never overwritten by a re-scan. With euros selected, it also understands `1.234,56`, `12,50 €` and receipt words such as Summe, Total TTC and Totale; with yuan selected, it understands `¥35`, `35.5元`, Chinese total and payment wording, and the seller on a VAT invoice; with pounds those rules are off. Chinese dates (e.g. `2026年10月9日`) are read in every currency. A receipt marked only in the other currency is flagged for checking, never converted.
- **Automatic cropping**: before reading, receipts are cropped, straightened and turned the right way up (both apps). On Android you can drag the corners in "Crop / straighten", and the exported PDF uses the cropped image; on Windows cropping is only used for reading and the export uses the original. Originals are always kept unchanged.
- **Batch import**: on Android, pick several files and check them one by one, resuming later if you close the app; on Windows, drag files anywhere onto the window or paste a copied WeChat image. Each image is one receipt. A multi-page PDF can be split into one receipt per page, with neighbouring pages joined where needed, or kept as one receipt; receipts are then read and confirmed one by one (from Android 0.5.0 / Windows 0.6.0).
- **Calendar**: green for business trips, red for office days, blue for leave; mark ranges of dates. Separate from expense types. The calendar also shows progress against the travel subsistence and local travel allowances.
- **Trip countries**: when marking a trip, choose the country and number of days. The UK is £50 a day; other countries in the company's Europe region use its daily subsistence rate in euros (e.g. Germany, France, the Netherlands €50; Switzerland and the Nordic countries €60; Italy, Spain, Poland and others €40). A receipt dated on a trip day switches to that country's currency, which you can change back. Trips to China are recorded in Chinese yuan with a running total only, as no daily allowance is set. Exchange rates aren't available yet, so on trips elsewhere yuan is changed back to the local currency with a notice.
- **Merchants by country**: if the merchant isn't read, pick one that is common in the trip country (up to five built in for each), switch country, or type any name. Add or remove merchants for each country in settings. The lists are saved on the device and kept when the app is updated; they aren't shared between phone and computer.
- **Allowance reminders** (reminders only; never block saving or exporting):
  - Travel subsistence: the country's daily rate × consecutive trip days, with any one day allowed to go over. A change of country, or an office, leave or unmarked day, starts a new trip; month and year boundaries don't. Only subsistence receipts in that country's currency count.
  - Local travel: £150 per calendar month, pound receipts only; hidden while the currency setting is euros or yuan.
  - Below the allowance it shows what's left; at it, fully used; above it, over.
- **Home**: confirmed totals, receipts to check and recently confirmed receipts at a glance. For the total, choose the period (this month by default, last month, the month shown in the calendar, this year, all time) and expense type; remembered on the device.
- **Export**: choose an expense type → date range → receipts, then get a combined PDF and an Excel file (details plus a summary by type, with no location column). Sorted by date, with Excel page numbers matching the PDF. File names follow the interface language, e.g. `2026-10-01_to_2026-10-31_Travel_Subsistence_Receipts.pdf` or `October_2026_Local_Travel_Summary.xlsx`. One export can mix currencies: each Excel row shows its currency and each currency is totalled separately. Only checked receipts can be exported.
- **Archive and Recycle Bin**: archive receipts after exporting. Both apps let you select several or all receipts, then move them to the Recycle Bin, restore them or delete them permanently; Android also lets you select by expense month and type, including in All receipts. Permanent deletion asks twice; the Recycle Bin keeps receipts for 30 days.
- **Duplicate warnings**: the same original file, or the same date, merchant and amount, is flagged as a possible duplicate, and you decide whether to keep it.
- **Backup**: both apps export a ZIP (originals + details + calendar). Windows can merge a backup back in; Android has no one-tap restore yet. Phone and computer backups aren't interchangeable.

## Main limits

- Scan results must be checked by hand, and the location is typed in. In a test on about 150 real receipts, date, amount and merchant were all right about 61% of the time.
- Android: 50 MB per attachment, 30 attachments per receipt, 200 pages per PDF, 200 pages per export. The combined PDF is made of page images, so it doesn't keep searchable text or digital signatures from the original PDFs (the originals are kept intact).
- Windows: 50 MB per file, 100 files per batch, 300 pages per export, 250 MB per backup.
- No zero amounts, refunds or currencies other than GBP, EUR and CNY. Dates written with European month names (e.g. `12. März 2026`) aren't read yet and need typing in.

## Building from source (Windows)

| Purpose | Run | Notes |
| --- | --- | --- |
| Set up the Android toolchain (first time) | `build.cmd` | Downloads JDK 17, Gradle 8.13 and Android SDK 36 into `.tools/`; you must accept the SDK licences |
| Android release | `tools\build-release-android.cmd` | Java tests, lint, signed APK, 16 KB alignment check; writes `output\BaoZhang-<version>.apk` |
| Android test build | `tools\build-apk-test.cmd` | As above, written to `output\test\` so it doesn't replace the release |
| Windows release | `tools\build-release-desktop.cmd` | Fetches Node 22, installs dependencies, builds, runs the tests (including a real-OCR smoke test), packages the Setup EXE and ZIP, then tests the packaged app |
| Both | `tools\build-release-all.cmd` | Runs the two release scripts in turn |
| Publish to GitHub | `tools\publish-release.cmd` | Needs the GitHub CLI and `gh auth login`; checks the hashes, then uploads the latest release |

Logs go to `output\`. Node tests: `node --test tests/parser.test.cjs tests/parser-sync.test.cjs tests/i18n.test.cjs tests/version-label.test.cjs`. For desktop development commands see [desktop/README.en.md](desktop/README.en.md).

The Android release must be signed with the original key to install over earlier versions. That key (`.tools/personal-release.p12`, `.tools/signing.properties`) is private and is not in this repository; a build from a fork will be signed with a different key and can't upgrade an installed copy of the published app.

The apps make no network requests at run time: the Android app has its internet permission removed, and the Windows app blocks all HTTP/HTTPS requests. Only build steps download tools, dependencies and OCR models.

Licence: no open-source licence has been chosen yet (`desktop/package.json` says `UNLICENSED`).

## Documents

- [User guide](docs/user-guide.en.md) ([中文](docs/user-guide.md))
- [Windows download and verification](docs/windows-download.en.md) ([中文](docs/windows-download.md))
- [Change log](docs/CHANGELOG.md) (Chinese): every change, the reason and the tests run.
- [AGENTS.md](AGENTS.md) (Chinese): development rules and business constraints.
- [docs/history/](docs/history/) (Chinese): notes and test records from older versions (out of date, for reference only).
