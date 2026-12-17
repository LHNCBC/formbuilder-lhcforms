# Change log

This project follows [Semantic Versioning](http://semver.org/).

## [12.14.0] 2026-12-17
### Added
- Contained Binary resources, such as images, audio and video. The Add menu of
  the form-level Contained resources table has an "Upload a binary" choice,
  which adds a local file of up to 10 MB as a contained Binary.
  - The table summary shows the size and content type.
  - The Binary view can replace the file, keeping the id, and can edit the id
    after a warning that references to the old id are not updated.
  - Deleting a resource, or changing a Binary's id, is blocked while any local
    reference refers to it, including an XHTML `src` or `href` attribute, e.g.
    an image in a rendering-xhtml extension, in help text, or in a Narrative.
  - `Binary.content` (STU3) is converted to `Binary.data` (R4 and R5) on import,
    and back on STU3 export. LHC-Forms renders images only from `Binary.data`,
    so contained images are not rendered from STU3 output.
  - The Binary view previews images, audio and video, including content types
    with parameters, such as `image/svg+xml; charset=utf-8`.
  - A Binary with the same value in `content` and `data` keeps one field. A
    Binary with different values keeps both, which is not valid FHIR, so a
    warning is shown on import, on export, in the Preview JSON, and in the
    Binary view. Replacing its file keeps only the new value. STU3 export
    also warns when a Binary has no content.
- A warning is shown when the form cannot be saved automatically in the
  browser's storage, for example when storage is full. The last successfully
  autosaved draft remains available to restore. A warning is also shown, once,
  when the browser's storage is not accessible at all, e.g. when the browser
  blocks it, unless a page that opened the form builder through the
  window-open API receives the changes.
- A warning on the home page while one or more other Form Builder sessions are
  open in the same browser. All sessions save the form automatically to the
  same place, so the saved form comes from whichever session was edited most
  recently, and the other sessions may not show its changes. The sessions are
  detected with the Web Locks API, or with BroadcastChannel messages where Web
  Locks is not available, e.g. over plain HTTP other than localhost.

### Changed
- The form is saved automatically in the browser's IndexedDB instead of local
  storage, so that forms with large contained Binary resources, beyond the
  5 MB limit of local storage, can be restored. A form saved in local storage
  by an earlier version is moved to IndexedDB when the form builder loads. If
  IndexedDB is not available, local storage is still used. The accepted terms
  of use are still kept in local and session storage.
  The browser asks for confirmation before the page is left while the form is
  still being saved, except when the form builder is opened or embedded by
  another page through the window-open API, which receives every update.

### Removed
- The unused Cypress test suite and its configuration. End-to-end tests use
  Playwright.

## [12.13.2] 2026-12-14
### Fixed
- Creating or updating a questionnaire on a FHIR server shows a spinner and
  blocks further clicks while the save is pending. The reply dialog displays
  server errors as text. After 60 seconds without a response, it advises
  checking the server before retrying.
- Create asks for the destination before reviewing restrictions. That server
  becomes the destination for Update once Create succeeds.
- Both Create and Update check contained-resource compatibility after the
  subject-type warning and include imports completed during either warning.

## [12.13.1] 2026-12-09
### Changed
- Simplified README by removing detailed restriction validation and Boolean
  checkbox documentation.

## [12.13.0] 2026-11-23
### Added
- Minimum/Maximum value and Minimum/Maximum length restrictions for decimal questions.
- Restriction validation in the question editor and tree, including numeric formats
  and ranges, conflicting bounds or value/length combinations, regex syntax, MIME
  types, and FHIR value fields.

### Changed
- Import reviews restriction issues before removing duplicate singular restrictions
  and unsupported restrictions. Supported invalid values remain available for correction;
  canceling leaves the current questionnaire unchanged.
- Preview displays an expandable restriction warning. File and FHIR server exports,
  and Save & Close to a host app, warn about restriction errors and allow users to
  cancel or export anyway.
- Invalid restriction values and their original FHIR fields and metadata are
  preserved during editing, preview, and export for later correction.
- Value restrictions on integer, string, and text questions with a fixed answer
  list remain hidden and inactive. Their values are retained for editing and
  autosave, restored when off-list answers are allowed, and omitted from external
  outputs while inactive.

### Fixed
- Null `item` properties at the questionnaire root or inside a question are
  treated as empty collections during import and cleanup, preserving the
  containing question and its restriction values.

## [12.12.0] 2026-11-12
### Added
- Cardinality validation for extensions with absolute URIs other than HTTP or
  HTTPS URLs, such as URNs. When a duplicate is entered, the selected FHIR
  server is searched for its StructureDefinition by the `url` search parameter,
  as for HTTP and HTTPS URLs. The URN itself is not requested. Relative URLs of
  child extensions, such as `option` and `expression`, are still not looked up.
- Support for Boolean checkboxes. Under "Question item control", choose
  "Check-box", "Radio Button", or "Unspecified" to leave the control to the
  renderer.
  - A checkbox has two states (true and false) when the answer is required and
    an explicit initial Boolean value is set. Otherwise, it has three states:
    true, false, and unanswered. A computed initial value alone does not select
    two-state mode.
  - Both checkbox modes use the standard `questionnaire-itemControl` extension
    with code `check-box`. Previewing both modes requires LHC-Forms 44.2.0 or
    later; 44.1.0 supports three-state Boolean checkboxes only.
  - The item editor shows the resulting checkbox mode as the required and
    initial-value settings change, and notes when the preview renderer is too old.

## [12.11.1] 2026-11-03
### Added
- The `disabledDisplay` field ("Hide or show this item when conditional display
  evaluates to 'false'?") has a "Use renderer default" option, which
  removes the value.
 
### Fixed
- The `disabledDisplay` field is now also shown for items that use an
  enableWhen expression as the conditional method. Before, it was shown only
  for enableWhen conditions.
- Selecting "enableWhen expression" as the conditional method without entering
  an expression no longer exports an incomplete extension without a URL.

## [12.11.0] 2026-10-27
### Added
- Contained resources of any FHIR resource type. The Add menu of the form-level
  Contained resources table can create a ValueSet, as before, upload a resource
  from a local JSON file, or import one from a FHIR server.
  - Server import lists the resource types that the server advertises, and
    searches them by the parameters the server advertises for the selected type:
    any text field (_content), resource ID (_id), or another search parameter.
    Parameters advertised for all resource types are included.
  - An imported resource without an ID gets a generated one. An ID that is not a
    non-empty JSON string, or not a valid FHIR id, is rejected. Resources with
    nested contained resources are rejected. `meta.versionId`,
    `meta.lastUpdated` and `meta.security` are removed after confirmation,
    because FHIR does not allow them on contained resources.
  - Importing a resource with the ID of an existing contained resource of the
    same type replaces its contents after confirmation and keeps the ID, so
    references to it stay valid.
  - ValueSets remain editable. Other resource types are shown as read-only JSON.
    Their JSON is exported unchanged, including `null` entries that keep values
    such as `given` aligned with their extensions in `_given`.
  - The FHIR version of each contained resource other than a ValueSet is
    recorded, from the server, file type, profile or containing Questionnaire,
    and kept across edits and autosaves. Preview and export warn when it differs
    from the output version, or is unknown. ValueSets do not trigger these
    warnings.
- Support for repeatable SDC `templateExtract` extensions on Questionnaires and
  Questionnaire items, using contained resources as templates, including
  FHIRPath expressions for extracted resource IDs and Bundle entry request
  fields. The expression editor is given the Questionnaire's items, also for
  form-level template extractions.
  - A contained resource cannot be deleted, or its ID changed, while a
    `templateExtract` extension on the Questionnaire or on any item references
    it. Deleting is also blocked while a `templateExtractBundle` extension
    references it.
  - A non-blocking warning is shown when `templateExtract` extensions at the
    same scope use the same template with identical expressions.
  - Discarding changes in the template extraction dialog asks for
    confirmation, as in the other editing dialogs.
  - Each optional expression of the template extraction dialog, such as
    `fullUrl` or `resourceId`, has a Clear button to remove it. The expression
    editor does not accept an empty expression.
  - An expression without text, such as a `fullUrl` with only a
    data-absent-reason extension in `_valueString`, is kept unchanged when the
    extraction is saved.
- A contained resource cannot be deleted while anything else in the
  Questionnaire refers to it by its local reference, such as an item's
  `answerValueSet`, an extension's `valueReference`, or another contained
  resource. The message shows where it is referenced. Only reference and
  canonical fields are checked, so ordinary text such as an item's `text` or
  `prefix` of `#1` does not prevent deleting the contained resource `1`.
- Added "Questionnaire Response JSON" and "Extracted Resources JSON" preview tabs for
  FHIR R5 output from the current form answers, including template- and
  observation-based extraction.
- Added a download button next to the copy button on the "Questionnaire JSON" tab.
- The item editor warns about items whose observation extraction relationship has
  no extracted ancestor item.

### Changed
- The ValueSet editor schema no longer carries its own unused copy of the FHIR
  definitions. Like the item and form-level schemas, it uses the definitions
  from `fhir-definitions.schema.json5`.
- Shortened preview tab titles. The order is now "Questionnaire JSON",
  "Rendered Form", "Questionnaire Response JSON" and "Extracted Resources JSON".
- The preview opens on "Rendered Form" by default. After that, in the same browser
  session, it reopens on "Questionnaire JSON" if that was the last visited tab.
- "Rendered Form" passes the questionnaire to LHC-Forms as FHIR R5, the version
  used by the form builder and by the snapshot tabs.

### Fixed
- `null` entries of repeating primitive elements, such as `derivedFrom`,
  `subjectType`, or `given` in an extension value, are kept when they align the
  values with the entries of the parallel `_` array, such as `_derivedFrom`,
  that have an `id` and/or extensions. They were removed on import, edit,
  export and autosave, which shifted the values against their extensions.
  `null` entries without such an entry are still removed.
- Importing or restoring a Questionnaire that has such `null` entries no longer
  fails: with `subjectType` values, or without a `meta.profile` that gives its
  FHIR version.
- The `_` arrays of repeating primitive elements inside complex values, such as
  `_given` in an extension's `valueHumanName`, `_line` in `valueAddress`,
  `_profile` in `meta`, or `_valueSet` in a contained ValueSet, are kept when
  the item or form is edited. They were removed before.
- When a value of such an element is removed, cleared, or reordered in the
  editor, e.g. a `subjectType` value, its `_` array entry moves with it. Before,
  the `_` array was left unchanged, so the remaining values got the ids and
  extensions of other values.
  - Entries of the `_` array beyond the last value, which belong to implicit
    trailing `null` values, are kept when values are added or removed.
  - The kept `null` entries are not reported as validation errors, such as
    "Expected type string but found type null" under Subject type in the
    form-level advanced fields, and no longer block saving a contained
    ValueSet.
- The Continue button of the start page is disabled, with a "Loading..."
  status, until the form builder has finished loading. Choosing to restore the
  autosaved form before that showed an empty page. If the autosaved form
  cannot be restored, an error is now shown and the start page stays. If
  LHC-Forms fails to load, Continue stays disabled for all the options,
  including "Start from scratch", because the form builder needs LHC-Forms to
  work properly.
- Fixed an NG0100 "expression changed after it was checked" error in
  development mode, caused by the tooltip of long text fields, such as an
  extension URL in the form-level advanced fields. Whether the tooltip is
  needed is now checked on hover, focus and input.
- Help items of a contained Questionnaire, such as a template for template-based
  extraction, are kept. They were removed on import.
- Attachment values of contained resources are kept unchanged on import and
  export, as the contained resource compatibility warning states. Exporting to
  R4 or STU3 removed their R5-only fields, such as `pages`, and sizes too large
  for those versions; importing changed their `size` to the R5 string format.
- The confirmation shown when discarding changes to a contained resource, and
  the error alert of the contained resource dialog, showed a blank header:
  their white title was shown without the colored background.
- FHIR server search text with reserved characters, such as `&`, `#`, `+` or
  `=`, is sent as text. Before, the search was split or cut off at them, so the
  server searched for something else.
- FHIR server search text with a `,`, `$`, `\`, or, for text parameters, `|`, is
  searched as text. Before, the server read a `,` as OR, so `Smith, John`
  searched for `Smith` or `John`. The `|` of a code search, such as
  `http://loinc.org|8867-4`, keeps its meaning.
- Importing a contained resource from a FHIR server no longer changes the
  server that the form is saved to. The server chosen for the import is used
  for that import only.
- The id and extensions of an extension's primitive value, such as
  `_valueString` of a `templateExtract` child, are kept when the extensions
  are edited. They were removed before. This holds however an extension is
  updated, including an update in place that adds a field the extension did not
  have when it was loaded.
- Changing the observation extraction relationship back to None kept the previous
  relationship in the questionnaire.
- A newly selected item showed the observation extraction setting of the previously
  selected item.

## [12.10.0] 2026-10-20
### Added
- Support for choosing the LHC-Forms version to load from the NLM server, or
  loading LHC-Forms from a deployment-hosted copy, configured with `version`
  and `source` in `assets/lforms-config.json5`. Without that configuration,
  the latest LHC-Forms version is loaded from the NLM server as before. The
  configured version must be 37.0.0 or later, and `source` may be the server
  root `/`. A warning is logged if the loaded version differs from the
  configured one. See README.md.
- Added form-level support for Questionnaire `jurisdiction` in the advanced fields,
  including multiple jurisdictions with text and multiple codings per jurisdiction.

### Fixed
- LHC-Forms loading failures, including an invalid `assets/lforms-config.json5`,
  were reported with the misleading prefix "JSON5 resources failed to load".
  They are now reported as "Failed to load LHC-Forms".

## [12.9.0] 2026-10-06
### Added
- Support for embedding the form builder in an iframe of the parent page, using
  the same `/window-open` messages as a window opened with `window.open()`. See
  API.md.
- An `aborted` message with the conversion error, sent when the user closes the
  form builder window while the questionnaire cannot be converted to the
  requested FHIR version. Previously, no message was sent in that case.

### Security
- The form builder accepts messages only from the window that opened it, or
  the page embedding it, and only if their origin exactly matches the origin of
  the `referrer` parameter. Previously, messages from any window and origin were
  accepted. Integrations that post from another window (e.g. a helper iframe),
  or from an origin that differs from the `referrer` (e.g. `localhost` vs.
  `127.0.0.1`), must be updated.
- The `referrer` parameter must be an absolute `http` or `https` URL, and
  messages are sent to its origin. Otherwise, it is ignored and the form
  builder runs without the window-open API.

### Changed
- The `closed` and `canceled` messages end the session. The form builder sends
  no further messages, including a pending `updateQuestionnaire` of the last
  edit, and ignores incoming messages.

### Fixed
- `Save & Close` no longer closes the form builder without sending the final
  questionnaire when it cannot be converted to the requested FHIR version. The
  error is shown again, and the form builder stays open so that it can be
  corrected.
- The form builder no longer fails to start when the browser blocks access to
  its storage, e.g. in a third-party iframe.

## [12.8.0] 2026-10-01
### Changed
- Changed the Questionnaire and contained ValueSet Description and Purpose
  fields to inline textareas to support multiline text.

### Fixed
- Removed LOINC from the Answer Choices System suggestions while preserving
  manually entered and imported LOINC-coded answers.
- Limited SNOMED System suggestions and answer lookup to users who enabled
  SNOMED support and accepted the SNOMED International Browser License Agreement.
- Updated the Answer Choices System field guidance to clarify that users can
  select a suggested system or enter their own.
- Cleared SNOMED license acceptance when SNOMED terminology support is disabled.

## [12.7.0] 2026-09-22
### Changed
- Changed the item-level Question text and Help text fields to inline textareas
  while preserving their CSS and XHTML controls.

### Fixed
- Fixed a crash when loading non-string primitive extensions in the
  string-with-css control.

## [12.6.0] 2026-09-16
### Added
- Added support for the `attachment` item data type. This includes the "Maximum size"
  restriction (entered with a Bytes/KB/MB/GB helper and stored in bytes) and the
  "Mime type" restriction, as well as an initial Attachment value (URL and file upload).

## [12.5.0] 2026-09-14
### Added
- Support choice orientation and column count for Questionnaire items.
- Added item-level support for the FHIR Questionnaire `questionnaire-hidden`
  extension.

### Fixed
- Prevented extensions managed by dedicated fields from being added or reassigned
  through the general Extensions editor. Inline validation now directs users to the
  appropriate dedicated field and identifies when it is located on a questionnaire
  item.

## [12.4.1] 2026-09-10
### Added
- Added `SECURITY.md`

## [12.4.0] 2026-08-26
### Added
- Added support for `questionnaire-minOccurs` and `questionnaire-maxOccurs` extensions
  via a combined Min/Max Occurs widget that is shown when an item allows repeats.

## [12.3.1] 2026-08-20
### Fixed
- Fixed preview failing to render for an item configured with both enableWhenExpression
  and enableWhen condition and behavior.

## [12.3.0] 2026-08-10
### Added
- Added cardinality validation for general extensions. Duplicate single-occurrence
  extension URLs are rejected at the same scope with an inline validation message,
  while known repeatable extensions can be added multiple times.
- Added form-level support for FHIR Questionnaire Usage Context, including
  CodeableConcept, Quantity, Range, and Reference values with FHIR validation
  and version-compatible export handling.

### Changed
- Refactored option widget inheritance with enableWhen answer option service.
- Migrated enableWhen answer-option inputs to directive-based wiring (replacing template-level service passing).
- Updated related template/class markup for enableWhen answer-option inputs in date, string, and time widgets.

## [12.2.1] 2026-08-04
### Changed
- Updated window-open API documentation.

## [12.2.0] 2026-07-30
### Added
- Added form-level support for Questionnaire identifier.

## [12.1.0] 2026-07-21
### Added
- When importing questions from LOINC, give option to the user to pick LOINC's LONG_COMMON_NAME/SHORTNAME/CONSUMER as text
  field, instead of its 'text' field.

- The preview dialog now warns when the questionnaire uses an answer value set but
  does not specify a preferred terminology server. The rendered preview loads answer
  lists using a default terminology server, but that default is not saved in the
  questionnaire output.

## [12.0.0] 2026-07-14
### Fixed
- Fix missing autocomplete-lhc styles after updating lforms@43.0.0.

## [11.3.1] 2026-07-10
### Fixed
- Fix parsing `window-open` path.

## [11.3.0] 2026-06-11
### Added
- Added form-level support for Questionnaire subjectType.
- Added form-level support for Questionnaire meta.

## [11.2.3] 2026-06-10
### Fixed
- Fix the change of SNOMED url.

## [11.2.2] 2026-06-08
### Fixed
- Fixed a bug in the Period display when adding multiple items to an array property.

## [11.2.1] 2026-05-22
### Added
- Exported Questionnaire JSON now follows FHIR canonical field order for all
  backbone elements (Questionnaire, Item, EnableWhen, AnswerOption, Initial).

## [11.2.0] 2026-05-22
### Added
- Added `effectivePeriod` to form level fields in the advanced section.
- Used the date range component for all `Period` schemas.

## [11.1.0] 2026-05-22
### Added
- Added support to create general FHIR extensions, including nested extensions.
- Added a link to GitHub repo.

## [11.0.15] 2026-05-17
### Changed
- Change the path of assets to use a relative path.

## [11.0.14] 2026-05-19
### Fixed
- Fix broken e2e tests.

## [11.0.13] 2026-03-30
### Changed
- Migrated end-to-end tests from Cypress to Playwright.
### Added
- Added Playwright test for Expression Editor autocomplete functionality.

## [11.0.12] 2026-03-20
### Fixed
- Fix `npm run start-public` to use dotenv files.

## [11.0.11] 2026-03-12
### Changed
- Fix some flaky playwright tests.
- Add dotenv variables to control user specific settings for e2e tests.

## [11.0.10] 2026-02-23
### Changed
- Mock data for LOINC, SNOMED, and UCUM calls in Cypress tests.

## [11.0.9] 2026-02-18
### Fixed
- Fixed cy-run-il spec glob to run all *.cy.ts tests.

## [11.0.8] 2026-02-10
### Added
- Added answerOptions validation.

## [11.0.7] 2026-02-05
### Fixed
- Fixed a bug in searching R5 FHIR server using item-code parameter.
- Fixed error handling when FHIR server throws errors on search.

## [11.0.6] 2026-01-30
### Fixed
- Fixed an issue with enableWhen answer coding when the coding was missing properties.
### Changed
- Updated the Expression Item Variables section to be collapsed by default.

## [11.0.5] 2026-01-25
### Added
- Added enableWhen answer validation to check values against answerOptions.

## [11.0.4] 2026-01-16
### Fixed
- Fixed an issue causing the display field to not appear when the system field is blank for answer options.
- Fixed an issue where the Angular 20 upgrade caused viewChecked$ to fail, resulting in the enableWhen
  error message appearing next to the icon.
- Fixed the enableWhen error icon appearing in the action column.
- Fixed action column icon overflow caused by increased width in the FortAwesome library upgrade.

## [11.0.3] 2026-01-13
### Added
- Implemented enableWhenExpression.

## [11.0.2] 2026-01-12
### Fixed
- Fixed an issue in preview json tabs where `no errors` message is
  displayed before running the validation.

## [11.0.1] 2026-01-09
### Fixed
- Fixed issue with unit autocomplete lookup for units that start with '/'.

## [11.0.0] 2025-12-31
### Changed
- Updated angular framework to version 20.x.x

## [10.3.13] 2025-12-17
### Added
- Added autocomplete lookup functionality to the answerOptions.

## [10.3.12] 2025-12-06
### Fixed
- Fixed issue with variable deletion not updating the list.
- Fix invalid source item in enableWhen condition.

## [10.3.11] 2025-12-05
### Fixed
- Upgrade to angular 19.2.x and fix npm audit issues.

## [10.3.10] 2025-11-18
### Added
- Added support for observation extract extension for valueCode.

## [10.3.9] 2025-10-13
### Fixed
- Ensure the 'Type initial value' option remains visible when toggling 'Create answer list' or switching items.
- Fixed issue where expression wasn't cleared when switching to 'Value Method: None' option.
### Changed
- Replace 'Unknown' type with a blank if varaibles do not contain a custom variable type extension.

## [10.3.8] 2025-09-26
### Added
- Added Cypress tests for form and item variables.

## [10.3.7] 2025-09-25
### Fixed
- Lock in @ctrl/ngx-codemirror version to 7.0.0.

## [10.3.6] 2025-08-26
### Fixed
- Fixed a validation issue with the initial value of the answer option.

## [10.3.5] 2025-08-29
### Fixed
- Fixed loading of LOINC panel from item level page.

## [10.3.4] 2025-08-20
### Changed
- Split the Cypress item-level test file into smaller files.

## [10.3.3] 2025-07-25
### Changed
- Fixed the issue with quantity unit lookup.

## [10.3.2] 2025-07-21
### Added
- Added the ability to create/update the Answer Expression.
- Added question item control.

## [10.3.1] 2025-07-14
### Fixed
- Fixed playwright test locator to find stacked dialog box.

## [10.3.0] 2025-07-11
### Added
- Added support for contained ValueSet resource.

## [10.2.1] 2025-06-25
### Added
- Added a time component for data type time.
- Changed date and dateTime input fields to use their respective components in
  item level fields.

## [10.2.0] 2025-06-25
### Changed
- Updated to use new ID lhc-tools-searchResults.
### Removed
- Removed autocomplete-lhc dependency.

## [10.1.2] 2025-06-09
- Fixed a bug on copying an item when a single item is in the sidebar tree.

## [10.1.1] 2025-06-02
### Fixed
- Fixed an issue where Answer valueset initial value did not display the 'display' field

## [10.1.0] 2025-05-29
### Added
- Enabled combining multiple displays and codes in a unit lookup.
- Added a variable extension at the questionnaire level.
### Fixed
- Fixed the no_match status when switching between Pick initial value and other value methods.
- Fixed the empty answer option check for all data types except coding.

## [10.0.7] 2025-05-19
### Fixed
- Fixed fhir version of questionnaire in window api output.

## [10.0.6] 2025-05-14
### Added
- Added entry format extension.
### Fixed
- Encoded ECL string of answerValueSet for SNOMED.
- Fixed missing answer list layout for some item types.
- Fixed the invalid enableWhen question throwing exception.
- Fixed the logic in the Value method to correctly display the expression extension.

## [10.0.5] 2025-04-16
### Added
- Added initial values for SNOMED and non-SNOMED answer value sets.

## [10.0.4] 2025-04-15
### Added
- Added Value Method field for selecting initial values.

## [10.0.3] 2025-04-10
### Fixed
- Removed encoding of answerValueSet for SNOMED.
- Changed default output of questionnaire to R4, when [using window api](/API.md)
- Refactored loading of LForms in mockLFormsLoader() to address random cypress test failures.
Added detailed log statements when the tests fail.

## [10.0.2] 2025-03-24
### Fixed
- Fixed a playwright test.

## [10.0.1] 2025-03-20
### Fixed
- Avoid angular@19.2.x versions in the dependency tree

## [10.0.0] 2025-01-09
### Added
- Added R5 features

## [9.7.7] 2025-03-04
### Changed
- Fixed an accessibility issue.

## [9.7.6] 2025-02-20
### Changed
- Upgraded to angular19

## [9.7.5] 2025-01-31
### Added
- Added item control list for display data type.

## [9.7.4] 2025-01-06
### Changed
- Updated README.md

## [9.7.3] 2024-12-11
### Changed
- Added validation and error handling for invalid enableWhen question.

## [9.7.2] 2024-12-10
### Added
- Added meta.tag field to form level attributes.

## [9.7.1] 2024-12-20
### Changed
- Remove unused ItemJsonEditorComponent.

## [9.7.0] 2024-12-09
### Added
- Added feature to re-order answer options in a question item.
### Changed
- Change background color of the focused node on the sidebar tree.
### Fixed
- Fixed intermittent failures of unit tests
- Fixed alignment of node with children in the sidebar tree.

## [9.6.13] 2024-11-18
### Changed
- Display the questionnaire title as 'Untitled Form' if it is empty.

## [9.6.12] 2024-11-20
### Added
- Added a message for FHIR server validation.

## [9.6.11] 2024-10-24
### Fixed
- Fix bug in units when adding a number type question from LOINC.
### Changed
- Added aria-labels to radio group elements to improve accessibility.

## [9.6.10] 2024-11-01
### Added
- Added functionality for item validation and corresponding error display.
- Added editable link id field.

## [9.6.9] 2024-10-17
### Changed
- Added Group Item Control options.

## [9.6.8] 2024-09-18
### Fixed
- Fixed help item showing as a node in the tree.
### Added
- Added support for extensions of rendering styles and rendering xhtml to
- question text, prefix and help text fields.

## [9.6.7] 2024-10-03
### Changed
- Split the 'header (group/display)' data type option into separate options.

## [9.6.6] 2024-09-27
### Added
- Added a reset button for the Answer Choices Default selection.

## [9.6.5] 2024-09-18
### Fixed
- Change protocol of hapi.fhir.org urls to https.

## [9.6.4] 2024-07-10
### Added
- Use $validate API on FHIR server to validate Questionnaire.
- Added `canceled` event type to messages sent to parent window when using window.open() API.

## [9.6.3] 2024-07-15
### Fixed
- Fixed the issue where the 'Terminology server' field was not refreshed when the 'SNOMED answer value set' option was selected and the ECL field changed.
### Changed
- Changed tooltip font, background and link colors.
- Updated the tooltip text to be read by screen reader.

## [9.6.2] 2024-07-03
### Changed
- Fix a bug to retain contained field in Questionnaire.

## [9.6.1] 2024-06-17
### Changed
- Update @lhncbc/ngx-schema-form to address a performance issue.

## [9.6.0] 2024-06-06
### Changed
- Accept terms of use only once a week.

## [9.5.1] 2024-06-04
### Added
- Added sequence numbers to questions in conditional display source field. (Thanks to @ghaliouss)

## [9.5.0] 2024-06-04
### Changed
- Upgraded to angular 17.

## [9.4.3] 2024-06-04
### Added
- Feature to add a copy of a selected node of a questionnaire item tree
  (contributed by @ghaliouss).

## [9.4.2] 2024-05-08
### Added
- Menu option to download LHC-Forms format.

## [9.4.1] 2024-04-29
### Added
- Added notice for window opener invocation.
### Fixed
- Display error messages in preview reported by lforms widget.

## [9.4.0] 2024-04-01
### Added
- Added a feature to invoke formbuilder from a parent window,
  in a new child window and optionally initialize it with a questionnaire.
- If opened from another window, the formbuilder will post a message
  back the parent window with the updated questionnaire. It will post a final message,
  when the child window is closed, with final version of questionnaire.

## [9.3.3] 2024-04-11
### Changed
- Added a tagline to header.
- Changed text in terms of use.
- Added text to preview dialog

## [9.3.2] 2024-04-08
### Fixed
- Fixed flaky unit tests.

## [9.3.1] 2024-03-28
### Fixed
- Fixed a cypress test.


## [9.3.0] 2024-02-013
### Changed
- Always use the latest lforms version for preview. The package is loaded
  at run time from the CDN.

## [9.2.8] 2024-02-06
### Fixed
- Fixed missing nested extensions.

## [9.2.7] 2024-02-06
### Fixed
- Disable unsupported date/time restrictions (Thanks to @ghaliouss)

## [9.2.6] 2024-02-06
### Fixed
- Fix enableWhen condition when source item is an answerValueSet.

## [9.2.5] 2024-01-30
### Fixed
- Fixed README.

## [9.2.4] 2024-01-22
### Fixed
- Fixed a bug where a wrong node in the sidebar tree is highlighted.

## [9.2.3] 2023-10-27
### Fixed
- Fixed a bug where the unit extensions are not removed when deleted from the input field.
- Fixed a bug where the system field is missing after loading an item with a non-ucum unit.
- Changed the help text field to allow multi-line input.

## [9.2.2] 2023-10-13
### Added
- Added item control extension to support radio and checkbox layout for answer list.

## [9.2.1] 2023-08-28
### Added
- Added support for stu3 export and import.

## [9.2.0] 2023-08-03
### Added
- Added these fields to advanced section in the form level fields:
  implicit rules, version, name, date, publisher, copyright, approvalDate, lastReviewDate
### Changed
- Converted schema and layout json files to json5 format.
- Refactored the widget configuration code for better organization of widgets defined in schema.

## [9.1.6] 2023-08-22
### Changed
- Updated the copy-lforms.js script to use the latest version (v34) of lforms.

## [9.1.5] 2023-08-08
### Changed
- Changed code field to be multiple instances.

## [9.1.4] 2023-07-21
### Fixed
- Fixed a bug which was missing scores in answerOption field.
- Replaced initial[x] objects with answerOption[x].initialSelected flag to indicate
  default answers in choice/open-choice type items.

## [9.1.3] 2023-07-21
### Fixed
- Updated lforms to 33.4.1 to fix a bug with list positioning of autocomplete input box
  in preview dialog.

## [9.1.2] 2023-07-11
### Added
- Add item control extension. For now, the support restricted to autocomplete in ValueSet fields.

## [9.1.1] 2023-07-07
### Fixed
- Fix z-index of autocomplete #searchResults window.

## [9.1.0] 2023-05-17
### Added
- Support for SNOMED value set URI.

## [9.0.3] 2023-05-17
### Fix
- Fix layout issues in answer-option-methods component.
- Upper case 'uri' in a label.

## [9.0.2] 2023-05-10
### Fix
- Fix display of validation errors for string component.
- Change Questionnaire.url validation to FHIR specified pattern.

## [9.0.1] 2023-05-08
### Added
- Added support for Questionnaire.url.

## [9.0.0] 2023-03-28
### Changed (Breaking changes)
- Updated angular to version 15.x.x
- Updated bootstrap version to 5.x.x
- Updated ngBootstrap version to 14.x.x
- Refactored radio button groups.

## [8.0.11] 2023-03-08
### Added
- Added support for answerValueSet field.
- Added display column to code field.
- Added terminology server field to form level fields and item level fields.
- Added collapse/expand panel for advanced fields.

### Changed
- Changed code field labels.
- Moved conditional display, observation link period, and observation extract fields to advanced panel.

### Fixed
- Fixed visibleIf issue with answerOption and code when visibility is false.

## [8.0.10] 2023-01-25
### Changed
- Display LOINC terms of use acceptance dialog after displaying home page.

## [8.0.9] 2023-01-09
### Fixed
- Fix screen reader announcing blank on tooltip icons.

## [8.0.8] 2023-01-06
### Added
- Support extension for observation extract.

## [8.0.7] 2022-12-14
### Added
- Support import of forms that are in LForms format.

## [8.0.6] 2022-12-13
### Fixed
- Fix display of decimal answer field in conditional display when source item is decimal type.

## [8.0.5]  2022-12-05
### Fixed
- Fix loading initial component when switched type from choice to decimal.

## [8.0.4] 2022-11-28
### Fixed
- Fix placing cursor position in integer input when invalid character is typed.

## [8.0.3] 2022-11-28
### Fixed
- Fixed item type and missing answer display strings when importing a LOINC question from CTSS.

## [8.0.2]  2022-11-22
### Fixed
 - Fix number type fields to accept decimal numbers.

## [8.0.1] 2022-11-21
### Changed
- Updated lforms to 33.0.0, which removed support for IE 11.

## [8.0.0]  2022-10-04
### Changed
 - Update angular version to 14.x.x
 - Update angular-tree-component to @bugsplat/angular-tree-component@13.0.1
 - Update ngx-schema-form to @lhncbc/ngx-schema-form@2.8.4-forked
### Added
 - Added context menu for nodes on the sidebar tree

## [7.0.15]  2022-07-14
### Fixed
 - Fix units in valueQuantity of initial field.
### Added
 - Add app version information to the header.
 - Add tabindex to active node in sidebar tree to improve accessibility.

## [7.0.14]  2022-07-07
### Fixed
 - In Conditional Display field, fixed missing answerBoolean field
 when condition is empty or not empty.
 - In Conditional Display field, fixed missing answer field when the
 first condition is based on empty or not empty.

## [7.0.13]  2022-06-09
### Changed
- Removed total score calculation.

## [7.0.12]  2022-05-24
### Fixed
- Fixed a bug which overwrites a node when clicking two nodes rapidly.
### Added
- Added a spinner to indicate loading of item into the editor.

## [7.0.11]  2022-05-04
### Fixed
- Fixed a bug in deleting last item in the tree.
- Fixed a bug in missing form level field values.

## [7.0.10]  2022-04-21
### Changed
- Load LOINC forms from CTSS.
### Added
- Add observation link period field.

## [7.0.9]  2022-04-06
### Fixed
- Fix test descriptions.

## [7.0.8]  2022-03-16
### Fixed
- Add warning dialog when replacing an existing form.

## [7.0.7]  2022-02-14
### Fixed
- Fix type display/group based on presence of child items.

## [7.0.6]  2022-02-10
### Fixed
- Fix missing answer coding in conditional display.

## [7.0.5]  2022-01-26
### Feature
- Add user specified FHIR server.
- Fix scrolling in conditional display source field.

## [7.0.4]  2022-01-20
### Maintenance
- Update LForms down load script.

## [7.0.3]  2022-01-18
### Fixed
- Fix setting FHIR context for lforms preview.

## [7.0.0]  2021-12-30
### Feature
- This version of form builder is revised using angular2 framework.
  The user interface is revised aligning with FHIR questionnaire definition.

## [6.5.2]  2021-10-05
### Fixed
- Fixed a bug that fails to load forms after loading a form with ValueSet
  having no terminology server.

## [6.5.1]  2021-09-30
### Fixed
- Changed broken CTSS url.

## [6.5.0]  2021-08-24
### Added
- Added support for attachment type.
- Updated nodejs to 14.17.5.

## [6.4.6]  2021-07-23
### Fixed
- Updated lforms to version 29.1.2, to get an update to fhirpath.js to fix an
  issue with choice types.

## [6.4.5]  2021-05-14
### Fixed.
- Fixed a bug in outputting FHIR choice orientation extension when
  displayControl.answerLayout.columns is one.
- Fixed a bug in changing the loinc code with prefix 'Modified_' when a loinc item is edited

## [6.4.4]  2021-05-12
### Updated.
- Updated formbuilder package to 29.0.3.

## [6.4.3]  2021-05-10
### Changed.
- Updated npm packages to address security vulnerabilities
- Updated link to contact us page.

## [6.4.2]  2021-04-16
### Added
- New NLM logo

## [6.4.1]  2021-02-09
### Updated
- Merged dependabot PR.

## [6.4.0]  2021-02-03
### Added
- Added functionality to narrow down the results from FHIR Server
  using a search term.
### Removed
- Removed delete buttons from search results of a FHIR server.

## [6.3.2]  2020-12-21
### Fixed
- Upgrade AngularJS to 1.8.x to address a security alert.

## [6.3.1]  2020-12-01
### Fixed
- Display FHIR search results, even if `Bundle.total` is absent.

## [6.3.0]  2020-10-14
### Added
- Import LOINC forms.

## [6.2.0]  2020-10-01
### Added
- Added support for FHIR Identifier. Thanks to contribution from https://github.com/ps-astangl

## [6.1.1]  2020-10-02
### Fixed
- Updated an npm package to address npm audit vulnerability.

## [6.1.0]  2020-09-08
### Added
- Added support for observation link period.
### Fixed
- Fixed a bug in skip logic, when skip logic source is pointing to its parent which is a question type.

## [6.0.1]  2020-08-05
### Fixed
- Fixed missing node id labels in the auto complete box for skip logic sources.
- Fixed problem with updating skip logic source list when link id is updated.

## [6.0.0]  2020-08-05
### Changed
- The range definition of skip logic trigger for numeric types is changed to align with FHIR enableWhen definition.
  This could be a breaking change if you have a form definition like the following.
    skipLogic = {
      condition = [{
        source: '1',
        trigger = {minExclusive: 10, maxExclusive: 100}
      }]
    }

  The above definition can be changed to the following to specify the range.
    skipLogic = {
      logic: 'ALL',
      condition = [{
        source: '1',
        trigger = {minExclusive: 10}
      },{
        source: '1',
        trigger = {maxExclusive: 100}
      }]
    }
- Changed UI to build skip logic condition to support exists and not exists operators.
- Fixed a bug in loading a FHIR questionnaire with enable when source of type boolean.
- Added a setting export format to R4 as default in the file export dialog.

## [5.2.0]  2020-06-22
### Updated
- Update lforms version to 25.0.0. It changed the FHIR extension url of calculated expression.

## [5.1.0]  2020-05-22
### Added
- Added input fields to support CSS styles on item name and prefix.

## [5.0.1]  2020-04-17
### Fixed
- Fixed a bug in selection of display item type.

## [5.0.0]  2020-04-17
### Changed
- Changed unique key of an item, from questionCode to linkId as per lforms version 24.0.0.
  Updated lforms package to 24.0.0.

## [4.1.0]  2020-04-02
### Changed
- Changed questionCodeSystem to accept any input, still defaults to 'Custom'.

## [4.0.0]  2020-03-03
### Fixed.
- Fixed skip logic trigger equal and not equal operators.
### Changed.
- Updated lforms package to 21.2.1. Since lforms package has a major version update,
  bumped up the major version in this package as well.

## [3.4.1]  2019-01-30
### Fixed.
- Fix import of lforms having calculationMethod field.

## [3.4.0]  2019-12-31
### Added.
- Support FHIR calculatedExpression extension. The extension will take FHIRPath expression.
  Validation of expression is not supported yet. The user is expected to enter a valid FHIRPath
  expression.
- Support FHIR display (LForms TITLE) type.
- Added a new field to select item type to align with FHIR notion of group, display and question.

## [3.3.1]  2019-12-19
### Changed.
- Improved performance on collection of skip logic sources.
- Fixed a problem in conversion of lforms panel after importing from lforms-service.

## [3.3.0]  2019-10-09
### Added.
- Updated lforms to support change in skip logic trigger definition.

## [3.2.0]  2019-10-09
### Added.
- Added support to specify third party fhir servers by the user.

## [3.1.6]  2019-09-16
### Fixed.
- Fixed a bug importing a file with an item having answer list and answerRequired fields.

## [3.1.5]  2019-09-10
### Added.
- Added support for TX data type.
### Changed.
- Remove default form name.
### Fixed.
- Fix a bug converting restrictions to corresponding FHIR extensions.

## [3.1.4]  2019-08-28
### Fixed.
- Fix a bug in conversion of `Questionnaire.code` in form level fields.
- Fix a bug in importing FHIR Questionnaire without meta field.

## [3.1.3]  2019-08-15
### Fixed.
- Fixed overwriting of linkId in `enableWhen.question`, when converted to FHIR Questionnaire.

### Changed
- Removed restriction on insisting code for answer lists.
### Added
- Added support for Questionnaire.item.prefix field

## [3.1.2]  2019-08-13
### Fixed.
- Fix file export problem.

## [3.1.1]  2019-07-30
### Fixed.
- Fix missing file in bower.json for wiredep output.

## [3.1.0]  2019-07-24
### Added.
- Added form level fields defined in FHIR Questionnaire.

## [3.0.10]  2019-07-19
### Added.
- Added a warning message about losing the changes when the browser tab is closed or new form is imported.

## [3.0.9]  2019-06-06
### Changed.
- Update node dependencies to fix npm audit vulnerabilities.

## [3.0.8]  2019-06-04
### Changed.
- Update lforms package.

## [3.0.7]  2019-05-20
### Changed.
- Remove CSP middleware, let the package users handle the csp headers.
- Fix critical npm audit alerts.

## [3.0.6]  2019-05-14
### Fixed.
- Fixed a bug in importing items with CNE/CWE type triggers in skip logic.

## [3.0.5]  2019-04-16
### Fixed.
- Fixed a bug in ui-tree display for multiple items on the root.
- Fixed a bug in importing R4 version of Questionnaire from the local disk.

## [3.0.4]  2019-04-11
### Fixed.
- Fixed restrictions output format to conform to latest lforms spec.
- Removed hard coded templateOptions in the lforms format for export.

## [3.0.3]  2019-03-22
### Fixed.
- Fix next/previous page display in FHIR results dialog.
- Fix errors in mocking FHIR server for protractor tests.

## [3.0.2]  2019-03-08
### Fixed.
- Fix errors in tests.

## [3.0.1]  2019-03-08
### Fixed.
-  Whitelist apis.google.com to allow google/facebook/twitter logins.

## [3.0.0]  2019-02-07
### Added.
-  Support exporting/importing R4 versions of FHIR format.
### Changed.
-  Breaking change: Added FHIR version number to the FHIR server definition in client/config.js. It is mandatory that the
servers are tagged with supported FHIR version such as R4, STU3 etc.

## [2.2.0]  2019-01-29
### Added.
-  Added displayControl. Supports questionLayout, answerLayout, and listColHeaders for now.

## [2.1.4]  2019-01-16
### Fixed.
-  Fixed a bug to include answer list and units when importing a LOINC question.

## [2.1.3]  2018-12-26
### Changed.
-  Updated lforms package which has support for parsing argonaut questionnaires.

## [2.1.2]  2018-11-27
### Fixed.
-  Add Google Analytics to white list of content security policy.

## [2.1.1]  2018-11-27
### Fixed.
-  Fix bower package name.

## [2.1.0]  2018-10-29
### Added.
-  Support to export and import FHIR Questionnaire to local disk.

## [2.0.0]  2018-10-29
### Changed.
- Changed module exports of the server. Newly exported functions
will help to pre-configure the express app with customized middlewares before doing
form builder specific configurations.

This is a breaking change due to signature changes in import/require statements if using
this as a npm package.

## [1.0.4]  2018-10-17
### Fixed
- Fixed bower packaging issues.

## [1.0.3]  2018-10-05
### Fixed
- Fixed npm audited vulnerabilities.

## [1.0.2]  2018-10-02
### Added
- In units field, units associated with item's loinc property are
ranked higher during the auto-completion.
### Fixed
- Fixed a bug in usage clause of the server.

## [1.0.1]  2018-09-28
### Changed
- Rename package

## [1.0.0]  2018-09-12
### Changed
- Cleanup code to release as open source

## [0.8.8]  2018-08-20
### Changed
- Updated node version to 8.11.4

## [0.8.7]  2018-07-20
### Changed
- Switch protractor browser from firefox to chrome and update protractor to 5.x.x

## [0.8.6]  2018-06-08
### Changed
- Used lforms-util logger to create web server access logs.
- Upgraded nodejs to version 8.11.3.

## [0.8.5]  2018-06-07
### Changed
- Changed units lookup from static list to ajax call to clinical table search
  service and used table format display for auto-completion.

## [0.8.4]  2018-06-01
### Added
- Used grunt wiredep to inject bower components into karma.conf.js

## [0.8.3]  2018-05-24
### Added
- Added tags for Google Analytics

## [0.8.2]  2018-05-14
### Fixed
- Fixed the behavior of the autocompleting field and Import button in the Import
  dialog so that the currently selected field value is what gets imported.

## [0.8.1]  2018-05-09
### Fixed
- Fixed a bug in importing questionCardinality and answerCardinality fields.

## [0.8.0]  2018-04-27
### Added
- Added support to access multiple FHIR servers.

## [0.7.1]  2018-04-05
### Added
- Added server redirect from urls with alias names to main production url.

## [0.7.0]  2018-04-03
### Added
- Added firebase authentication.
- Added Export and import from FHIR server
- moved advanced panel items under their boolean as skip logic items.

## [0.6.6]  2017-11-29
### Changed
- Update pm2 package and remove nsp exception on moment package.

## [0.6.5]  2017-11-21
### Changed
- Updated npm packages and nodejs.

## [0.6.1]  2017-06-15
### Changed
- The scroll bars on the preview panel are moved from
  whole panel to tab content.

## [0.6.0]  2017-06-12
### Added
- Added FHIR output to preview source tabs.
### Fixed
- Fixed popup menu display under production environment.

## [0.5.0]  2017-05-31
### Added
- Added popup menu to the nodes on the sidebar.
- Added dialog box to capture target item to
  move nodes on the sidebar using popup menu items.
### Fixed
- Addressed some accessibility issues.
- Fixed converting section/header to regular item
- Fixed displaying other in answer list item.
### Changed
- Changed Text and Code fields to be required.
