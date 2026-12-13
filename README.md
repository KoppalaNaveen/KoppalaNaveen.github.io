# Koppala Naveen — Developer Portfolio

A responsive static portfolio built with HTML, CSS, and vanilla JavaScript. Portfolio management uses IndexedDB in the current browser; it does not use Firebase, another cloud database, or a backend.

The public page uses a shared IntersectionObserver-based reveal system for section content, project cards, learning entries, and dynamic section cards. Reveals replay when content leaves and re-enters the viewport and are disabled for reduced-motion preferences.

## Run locally

1. Open the project folder in VS Code.
2. Start a local web server (for example, VS Code Live Server) and open `index.html`.
3. Open `admin.html` directly to access the local portfolio manager.

Use the same origin when switching between the public page and admin page. `file://`, localhost, and a hosted domain each have separate browser storage. The admin passphrase setup uses Web Crypto; if it is unavailable in the browser, use localhost or a secure origin.

## Local management and limitations

The admin page asks you to create a passphrase on first use. A salted PBKDF2 hash is stored in IndexedDB and a per-tab session marker is used for the dashboard. This is only a casual browser-side gate: a visitor with access to the page source, browser tools, or the same browser profile can bypass it or inspect/modify stored data. It is not secure authentication and must not be used to protect sensitive information or a public production CMS.

Projects, learning entries, dynamic sections, section content, portfolio settings, and managed file Blobs are persisted in the browser database `koppala-naveen-portfolio`. Existing records are preserved during the additive version-4 upgrade. The schema has:

- `projects` — project records keyed by `id`, with publication, featured, and display-order indexes.
- `learning` — learning entries keyed by `id`, with publication and display-order indexes.
- `sections` — custom public section records keyed by `id`, indexed by publication state and display order.
- `sectionEntries` — content records keyed by `id`, linked to sections by `sectionId`, indexed by publication state and display order.
- `assets` — project, profile photo, section, Resume PDF, and other managed Blobs keyed by `id`, indexed by `ownerId`.
- `meta` — migration markers, profile photo and Resume pointers, and the local passphrase hash.
- `settings` — the editable public profile settings record.

Profile/About and Contact details, social URLs, Skills / Toolkit groups, Freelancing Services, Experience, Education, footer text/navigation, built-in visibility, and section archive state are managed through the existing `settings` record. Built-in sections are visible unless their ID is listed in `hiddenPortfolioSections`; section archives are stored separately as namespaced `builtin:<id>` or `custom:<id>` keys in `archivedPortfolioSections`. Archiving hides a section without changing publication state, content, records, IDs, order, or assets. This adds no IndexedDB stores or schema-version changes. Settings updates refresh the public page across open tabs.

The Admin Dashboard keeps its original Overview, Projects, Learning, Sections, Research, Resume, Profile, and Backup & Restore navigation. The Portfolio Sections index opens existing management panels in place, including Hero/Profile, without changing the sidebar selection. All Sections, Visible Sections, Invisible Sections, and Archived Sections filters show dynamic counts. The Delete Section selector and editor Archive Section action both archive reversibly; publication and archive states remain separate, and section records, entries, and assets are preserved. Restore returns a section to its prior visible or invisible state. Backup export includes archive state, and older backups without archive metadata remain compatible. The Experience editor stores structured `startDate` and `endDate` values in portfolio settings while retaining legacy `date`, `dateRange`, and `period` values for backward-compatible display. Projects, Learning, Research, Resume, and Profile continue to use their existing management workflows.

The public page reads published records from IndexedDB on that same browser origin. If local storage is unavailable or has no project records, the checked-in defaults are used. Unpublished records and their entries are not rendered publicly; the retained ThreatShield record is a draft. Dynamic sections support custom titles, descriptions, types, ordering, publication controls, optional images/icons, flexible content fields, tags, external links, and optional PDF/image attachments. Deleting an individual content entry deletes its owned files; archiving a section preserves all section data and assets. Public rendering uses DOM text nodes and validates outbound links.

Resume Management and Research & Publications are available only in the local Admin Dashboard. Resume and research PDFs validate extension, MIME type, file signature, and a 25 MB size limit before saving to the existing `assets` store. Research papers reuse `sections` and `sectionEntries`; optional academic researcher-profile links are stored separately in `settings.academicProfiles`. Paper-level indexing/publication links are kept separate from researcher-profile links. Public pages render only published sections and papers, and only enabled profile links; supplied links are not represented as independently verified indexing claims.

Create a complete JSON backup before moving browsers or origins. Version-5 complete backups contain projects, learning entries, dynamic sections and entries, research references, academic profile links, profile settings (including hidden built-in-section IDs), Resume metadata, and managed images/PDFs encoded as base64. Restore validates and previews records and files, requires confirmation, downloads a safety backup, then replaces portfolio data in one IndexedDB transaction. When a backup predates hidden-section settings, restore preserves the current hidden-section state when one exists; otherwise built-in sections remain visible by default. Restoring an older backup that has no Resume metadata preserves the current Resume; backups older than version 5 also preserve current research records and academic profiles absent from the backup. The passphrase record is preserved. Legacy version-1 records-only imports remain available for merging projects and learning entries.

## Contact form

The contact form continues to use the existing EmailJS integration and configured identifiers in `script.js`. The visitor's email is passed as `reply_to`; the portfolio owner's email address is not displayed on the public page.

The EmailJS dashboard must have a connected service and template configured for the existing identifiers. Confirm the template's **To Email** and these variables:

- `{{from_name}}`
- `{{from_email}}`
- `{{subject}}`
- `{{message}}`
- `{{reply_to}}`

The EmailJS public key is intended for browser use. Never put private API keys or email account passwords in frontend code. Configure EmailJS rate limits and anti-spam protections before publishing.

## Project information

Project data and implementation details are in `portfolio-defaults.js`; local database records take precedence after setup. Existing project IDs are preserved during the schema upgrade. Repository and live demo links remain empty unless real URLs are provided. Do not treat local passphrase protection as a production access-control system.

## Before publishing

- Add verified GitHub and LinkedIn links and upload a Resume PDF from Admin Dashboard if available.
- Remember: local IndexedDB changes do not change the hosted public site. Publish reviewed content through a separate deployment workflow.
- Do not deploy the local management page as a public CMS or store secrets in browser storage.
