## What is NLM Form Builder?
[NLM Form Builder](https://formbuilder.nlm.nih.gov) is an open source web application to create and edit a
[FHIR Questionnaire](https://hl7.org/fhir/questionnaire.html) resource. The application
creates input forms supporting medical terminologies such as
[LOINC](https://loinc.org) and [SNOMED](https://www.snomed.org). This tool is
written in the Angular framework and is developed by the [Lister Hill National Center
for Biomedical Communications (LHNCBC)](https://lhbcbc.nlm.nih.gov), [National
Library of Medicine (NLM)](https://www.nlm.nih.gov), part of the [National
Institutes of Health (NIH)](https://www.nih.gov). It includes a preview of the
generated form using [LHC-Forms](https://lhncbc.github.io/lforms/)
widget.

## Minimum and maximum value restrictions

Form Builder currently supports editing and validating Minimum/Maximum value
restrictions only for integer and decimal questions. The FHIR
[`minValue` extension](https://hl7.org/fhir/extensions/StructureDefinition-minValue.html)
also permits date, dateTime, time, and Quantity values; these additional types are
not currently supported by Form Builder's Minimum/Maximum value editor or validation.

For integer, string, and text questions with an answer list, a missing answer
constraint is treated as "Restrict to the list". Value restrictions are hidden,
excluded from restriction validation, and omitted from Preview, exports, and host
messages while that constraint applies. Their original values remain in the
editor and autosave. Selecting "Allow off list" or "Allow free text" restores
the restrictions and their validation. Exporting and reimporting a questionnaire
cannot restore inactive restrictions that were omitted from that export.

Import review lists restrictions that Form Builder does not support for attachment,
string, text, integer, and decimal questions (for example, a regex pattern on an
integer question), and continuing removes them. Restrictions on other question types,
such as date, time, dateTime, url, and quantity, are not validated and are kept as
imported, except that duplicate copies of a singular restriction are removed, keeping
the first. Editing and validating restrictions for date, time, dateTime, and url
questions is not yet supported.

When a supported restriction extension contains multiple `value[x]` fields, including while inactive,
import review shows which field and value will be kept and which will be removed.
This includes a competing primitive represented only by its `_value[x]` metadata;
a scalar and its matching companion count as one value choice.
Continuing keeps the field matching the expected value type (for example,
`valueInteger` for an integer question's Maximum value), or the first value field
if the expected field is missing. The retained value is still flagged for correction
if invalid. Canceling the import leaves the current form unchanged.

Restoring an autosaved form reviews any unresolved competing restriction value fields
before opening the editor. Other restriction validation errors do not repeat import
review. Canceling restoration leaves the saved copy unchanged.

Changing a restriction's value type moves its primitive metadata to the matching
`_value[x]` companion, preserving its ID and nested extensions. Removing a restriction
also removes its metadata. Values that cannot be converted exactly remain flagged
for correction rather than being rounded or truncated.

For numeric questions, validation also checks whether any answer within the allowed
value range can fit the Maximum length. Length counts input characters, including
signs and decimal points; decimal answers may use exponent notation. Minimum length
does not imply a minimum numeric value: for example, `-10`, `1.5`, and integer input
`010` each have three characters and satisfy Maximum value 10.

## Regex pattern restrictions

For string and text questions, Form Builder checks regex syntax using the browser's
[JavaScript `RegExp` constructor](https://tc39.es/ecma262/multipage/text-processing.html#sec-regexp-pattern-flags).
It accepts plain patterns (for example, `^[A-Z]+$`) and `/pattern/flags` (for example,
`/^[a-z]+$/i`), following the parsing used by
[LHC-Forms](https://github.com/LHNCBC/lforms/blob/master/src/lib/lforms/lhc-form-validation.js).
Patterns are compiled to check syntax; this check does not run them against answers.

Invalid patterns show errors in the question editor and confirmation warnings during
import and export. Preview opens directly with a compact warning above its tabs;
selecting "Show issues" expands the details.
Continuing preserves the original pattern. Clearing the field
removes the restriction. Patterns are not trimmed or rewritten by validation.

## Licensing and Copyright Notice
See [LICENSE.md](LICENSE.md).

## Customizing and Contributing
If you wish to revise this package, the following steps will allow you install
and to make changes and test them.

### Installation

**Note**: The application is developed on a Linux platform. Therefore, the following
instructions are for those who are familiar with Linux systems.

1. **Install Node.js**:
  - Ensure that you install a version of Node.js that is compatible with the application. You can check the required version in the `bashrc.formbuilder` file included in the root of the project folder.
  - You can use a version manager like `nvm` (Node Version Manager) to install Node.js:
    ```bash
    curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.1/install.sh | bash
    source ~/.bashrc
    nvm install <version>
    nvm use <version>
    ```

2. **Clone the repository**:
  - Clone the repository from GitHub and navigate to its directory:
    ```bash
    git clone https://github.com/LHNCBC/formbuilder-lhcforms.git
    cd formbuilder-lhcforms
    ```

3. **Install dependencies**:
  - Run the following command to install the necessary dependencies:
    ```bash
    npm ci
    ```

4. **Build the application**:
  - Run the build command to create the build files in the `./dist` folder:
    ```bash
    npm run build
    ```

5. **Start the development server**:
  - To start the development server, run:
    ```bash
    npm run start
    ```
  - Navigate to the provided local development server URL (this is usually `http://localhost:9030`).

    **OR**

  - If you need to access the dev server from a different machine, use:
    ```bash
    npm run start-public
    ```

6. **Run tests**:
  - To run the unit tests and end-to-end (e2e) tests, use the following command:
    ```bash
    npm run test
    ```

### Environment configuration

This project uses `dotenv-cli` with cascading env files so each user can override ports/URLs locally without changing scripts.

- Default settings live in `.env`.
- User-specific overrides go in `.env.local` (this file is not committed).

To customize your ports/URLs:

```bash
cp .env .env.local
# Edit .env.local as needed
```

The npm scripts automatically load `.env` plus `.env.local` (when present), with `.env.local` taking precedence.

### Choosing the LHC-Forms version and server

By default, the form builder loads the latest version of LHC-Forms from
https://lhcforms-static.nlm.nih.gov/lforms-versions/ at run time. To change that, set `source` and/or
`version` in `assets/lforms-config.json5`. Edit `src/assets/lforms-config.json5` before building, or the copy
in the `assets` folder of the built application. The file is in [JSON5](https://json5.org/) format, and its
comments describe both values.

To load a specific version from the NLM server, set only `version`:

```json5
{
  source: "",
  version: "44.2.0"
}
```

To use a fixed copy served by your own server instead (for example a version that matches the forms renderer
of your application), set both values:

```json5
{
  // Base URL of the LHC-Forms files.
  source: "/path/to/lforms-44.2.0",
  // X.Y.Z version of the LHC-Forms files at source.
  version: "44.2.0"
}
```

`source` is the base URL of the extracted
[LHC-Forms release](https://lhcforms-static.nlm.nih.gov/lforms-versions/) (or of `dist/lforms` of the
`lforms` npm package). A relative URL is resolved against the form builder's base URL (`<base href>`), and
`/` is the root of the server. The base URL must contain `webcomponent/styles.css`,
`webcomponent/assets/lib/zone.min.js`, `webcomponent/lhc-forms.js` and `fhir/lformsFHIRAll.min.js`. `version`
must be the `X.Y.Z` version, 37.0.0 or later, of that copy, or of the release on the NLM server if `source` is
not set; older versions lack features the form builder requires, such as FHIR R5 support. The form builder
logs a warning in the browser console if the version of the loaded copy differs from `version`. Use a recent
LHC-Forms version; the form builder is developed and tested with the latest one.

The default behavior applies if the file is missing or empty, or if both values are empty or omitted. It also
applies if the file cannot be read: on an HTTP error other than 404, the form builder logs a warning in the
browser console and loads the latest version from the NLM server, even if the file sets `source`. A response
with the content type `text/html` is treated as a missing file, without a warning, because single-page
application servers return their HTML page for missing files. Make sure the file is served as-is (for
example, not behind a login page) if your deployment must not load LHC-Forms from the NLM server. If the
file is not valid JSON5, has `source` without `version`, or has an invalid `version`, the form builder reports
an error instead of loading LHC-Forms. It also reports an error, without falling back to another version, if
the configured version cannot be loaded. Browsers may cache the file, so configure your server to revalidate
it if you change it after deployment.

#### Boolean checkbox preview

Previewing both Boolean checkbox modes requires **LHC-Forms 44.2.0 or later**. Version 44.1.0 supports
three-state Boolean checkboxes only; it renders a checkbox with three states even when the question is
required and has an initial value. See the [LHC-Forms release notes](https://github.com/LHNCBC/lforms/blob/master/CHANGELOG.md).
Set `version: "44.2.0"` or a later version in `lforms-config.json5` using the configuration above.
The Question item control browser tests pin 44.2.0 independently of the deployment configuration.

For a Boolean question, **Question item control** offers **Check-box**, **Radio Button**, and
**Unspecified**. A checkbox has two states (true and false) when **Answer required** is **Yes** and
**Value method** is **Pick initial value** with an **Initial value** of **Yes** or **No**. Otherwise, it has
three states, including unanswered. A computed initial value alone does not select two-state mode.
The editor shows the resulting mode and updates it when these settings change. Repeating a question
does not change its selected control. **Unspecified** leaves the choice to the renderer; LHC-Forms
defaults to radio buttons for Boolean questions.

Both checkbox modes export the standard `questionnaire-itemControl` extension with code `check-box`;
the required flag and initial Boolean value determine the mode.

The editor follows LHC-Forms' lookup of the first item-control coding. If that code is unrecognized,
**Unspecified** is selected and Preview uses its default control. The imported extension is kept during
unrelated edits. Selecting an explicit control puts its standard coding first for LHC-Forms. When that
coding already describes the chosen control, the extension's IDs, text, and additional codings are kept.
Choosing a different control keeps the IDs and other metadata, but replaces the old text and codings.
Explicitly choosing **Unspecified** removes the item-control extension.

## **Contributing**
  - If you plan to contribute new functionality, it is important to coordinate with the maintainers to ensure proper integration and to avoid duplicating efforts. Reach out to the maintainers for guidance on contributing.

If you encounter any issues during the installation or setup process, consult the project's documentation or reach out to the maintainers for further assistance.
## Application Programming Interface (API)
The form builder is an application. However, it is possible to control it via
JavaScript from another web page. Refer to [API.md](API.md)
for documentation.
