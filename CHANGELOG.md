# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.14.3] - 2026-12-16

### Added
- Added the feature "Profile Conformance" to check the conformance of a metadata entity to a profile
  - This feature is only available if at least one profile is active
  - The feature can be used through the UI and by the AI Assistant

### Fixed
- The AI Assistant chat box should now properly stick to the bottom while streaming the LLMs output
- Landing page layout improvements
- Shift icon for action keyboard shortcuts now rendered as UTF-8 symbol

### Changed
- Dependency updates

## [1.14.2] - 2026-11-05

### Added
- Added star rating that is shown after an RO-Crate is exported that sends feedback to the feedback service

### Changed
- Replaced two quickstart RO-Crates with better ones
- Dependency updates, upgraded to Node.js v26 in Docker Image

## [1.14.1] - 2026-10-27

### Fixed
- Fixed a problem where references between entities were not correctly displayed in the graph and in the find references modal
- Entities should now be linked to each other more reliably
- Removed confusing tour progress text in the main menu

### Changed
- Dependency updates

## [1.14.0] - 2026-10-20

### Added
- Added profile handling to NovaCrate
  - NovaCrate will attempt to load any referenced profiles via the `conformsTo` property of the root entity
    - User approval must be given for unknown profile URLs, which can be done through a new section in the settings
  - Active profiles enhance the editor in many different places, such as the modal for creating entities and the modal for adding properties to entities
  - Added a profiles section to the context page to understand active profiles and their effects
  - The only supported profile at the moment is the Workflow Profile. Work is in progress to allow creating and using custom profiles.
- Added a guided tour through the main functions of the editor (start it through the Editor menu of in the main menu)
- Added a new feedback form for easier feedback and bug reporting

### Changed
- Adjusted the design around the header of the entity editor for better clarity and space efficiency
- Improved the design of the landing page to inform about the core capabilities of RO-Crates and NovaCrate
- Small design improvements throughout the editor

### Fixed
- Numerous bug fixes and improvements throughout the editor

## [1.13.2] - 2026-09-04

The next release 1.14 will include support for RO-Crate profiles. 
Some more work will be necessary until the release is ready.
Note that there will be no new updates until 2026-10-05.

### Changed
- Dependency updates

## [1.13.1] - 2026-08-04

### Changed
- Removed the AI Assistant banner from the homepage
- The AI Assistant panel is now closed by default, but remembers if it was open previously

### Fixed
- Security updates

## [1.13.0] - 2026-07-13

### Added
- Added support for the RO-Crate v1.3.0 specification
- Added help tooltips to the AI Assistant configuration modal
- The graph view now remembers the last viewport position and node layout for the duration of the session
- Added a highlight to all edges connected to the selected entity in the graph view
- Added a simple CSV viewer to the file explorer
- Added options for exporting a crate without compression (especially useful for large crates)

### Changed
- The text viewer is now shown for any file with type text/* (if there is no other default)
- The main menu now allows creating new RO-Crates from (multiple) files
- Updated the documentation modal to add links to guides on GitHub and the YouTube tutorial series

### Fixed
- Creating an RO-Crate from a file or folder with an existing ro-crate-metadata.json now works correctly

## [1.12.0] - 2026-06-25

### Added

- Added an **AI Assistant** to NovaCrate. It can be enabled with a button on the top right of the page.
    - Supported LLM providers are: OpenAI, Anthropic, OpenRouter, OpenAI-Compatible (such as Open WebUI)
    - The AI Assistant supports a number of tools, such as entity listing, entity editing, and file reading.
- Added a tabbed interface to the file explorer, resembling that of the entity explorer. You can now open multiple files and switch between them effortlessly.
- Added the ability to change the type of the viewer in the file explorer. You can choose between the preexisting integrated viewers: Text view, Image view, Iframe view. This should be especially useful for file types that are not correctly recognized automatically. This also sets the groundwork for extending NovaCrate with other viewers (e.g. CSV) in the future
- Added missing tooltips to some buttons

### Fixed

- Fixed security vulnerabilities and installed countermeasures against npm supply chain attacks
- Fixed a validation issue where Dataset entities were not being validated correctly
- Fixed the search button in entity explorer
- Fixed the tooltip of a button in the file explorer
- Aligned opening delay of all tooltips

### Removed
- Removed the object viewer from the file explorer for security reasons. To display PDFs, the iframe viewer is used instead.

## [1.11.1] - 2026-05-18

### Fixed
- The docker build was broken in 1.11.0 and is fixed in this release

## [1.11.0] - 2026-05-18

### Added
- Added the ability to embed a restricted parent-controlled NovaCrate instance in an iframe for use in other websites.
  - The optional environment variable `IFRAME_TARGET_ORIGIN` has been added to control the allowed origin of the parent page.
  - The path parameter `iframe` was added in addition to the query parameter `full` to distinguish between iframe mode and full mode
  - Currently, some limitations apply for the iframe. Take a look at the documentation at docs/iframe-interface.md for more information.
- Added internal feature flags to disable certain features for different backends

### Changed

- Reengineered the core of the NovaCrate application to make it more modular, extensible, and maintainable. Some behavioral changes in the editor are expected; the functionality should not be impacted, though.
- Improved and hardened the RO-Crate import schema checks

### Fixed

- Fixed import of RO-Crates where the metadata contained null values
- Fixed formatting of camelCase names

## [1.10.1] - 2026-05-04

### Fixed

- Fixed handling of custom vocabularies where an entry has more than one type
- Improved formatting of types containing a slash

## [1.10.0] - 2026-04-17

### Added

- Added impact analysis to the entity deletion modal. It informs the user over how many entities and files/folders will be deleted.
- Added the option to delete entities but keep corresponding files/folders.

### Changed

- Added more content to the landing page to increase findability

## [1.9.0] - 2026-03-10

### Added
- Added a new tree-based file explorer based on the React Arborist library
  - Includes the ability for moving one or more files to a different folder through drag-and-drop
  - Includes renaming files or folders inline in the explorer
- Added tree-based file explorer to the entity creation modal for selecting the target folder for a new file or folder
- Added proper handling of custom types defined in the context of the crate
- Internal: Added unit testing capabilities with jest
- The JSON Editor can now be used even if the ro-crate-metadata.json file does not parse as JSON. This allows fixing metadata files with invalid JSON directly inside the editor.

### Fixed
- Fixed issues relating to renaming files and folders, especially leading to broken entity references when renaming a folder
- Correctly determine whether a schema for a type is loaded or not
- Fixed NovaCrate logo in main menu
- If the crate context contains elements that can't be parsed, an error message will be shown instead of silently ignoring the failure.
- Fixed air quality example in quickstart

### Changed
- Entity IDs and file/folder names are no longer being URL-encoded when they are created through NovaCrate. The specification only requires encoding spaces and `%` characters, which will be covered in another release. Previously, NovaCrate was too aggressive in encoding entity IDs, and also encoded file and folder names, leading to invalid names on Windows.

## [1.8.1] - 2026-02-17

### Fixed
- Fixed some files not being previewed correctly in Safari and Chrome

## [1.8.0] - 2026-02-12

### Added
- Added a popup that appears after exporting a crate to ask for feedback and show how to cite the editor
  - The feedback popup can be disabled by checking "Don't show again" at the bottom of the popup
- Added citing guidance to the about modal
- Added hints about person identifier and organization identifier to the entity creation modal
- Added "light rays" animation to the landing page to make it less boring
- Added a "Use as Template" button to the main menu for duplicating crates and using them as a template for a new crate
- Added two more example crates to the quickstart button in the main menu

### Fixed
- Internal optimizations
- Fixed a bug where the last page in the main menu crate list was opened once a crate was created
- Handle context initialisation failures

### Changed
- Improved explanation of the identifier field during entity creation
- Hide autofilled fields like name and path until a file or folder is uploaded during entity creation
- Adjusted folder upload input in the create crate modal, so it is easier to understand

### Removed
- Removed the ability to copy the internal crate identifier. This feature was included for the java backend not used anymore.
- The GitHub Pages instance is no longer maintained.

## [1.7.1] - 2026-01-27

### Fixed
- Include the font (Geist) used in the logo SVG to properly display it on all systems
- Fixed a bug where the editor would repeatedly crash when changing sorting options in the entity explorer
- Fixed a bug where the NovaCrate logo in the main menu was not loaded due to a missing base path

## [1.7.0] - 2026-01-22

### Added
- Added a CHANGELOG.md file to the repository
- Added a Changelog modal in the main menu of the editor (/editor)

### Changed
- The landing page has been redesigned to improve the user experience.
- The design of the editor has been slightly changed, introducing additional spacing and rounded corners.

## [1.6.0] - 2026-01-12

### Added

- Import Person entities from ORCID
- Import Organization entities from ROR
- Some technical documentation

## [1.5.0] - 2025-12-18

### Added

- Entity Explorer can now be organized by three categories and sorted by three different criteria.

### Fixed

- Performance improvements. Fixed major lag spikes, performance should be much better now.

### Deprecated

- The NovaCrate instance on GitHub Pages will be discontinued. A notice has been added to the landing page. The instance at [https://novacrate.datamanager.kit.edu/](https://novacrate.datamanager.kit.edu/) is the official instance from now on.

## [1.4.1] - 2025-12-04

### Fixed

- Minor UI fix

## [1.4.0] - 2025-11-06

### Added

- Added an information page at the top level (/)
- Entity editor tabs are now pushed to browser history, so they can be navigated using the backwards and forwards buttons.
- Added notification about unsaved changes when leaving the editor.

### Fixed

- Fixed a bug where the editor kept hanging when loading a crate with the same context as before.

## Versions older than 1.4.0

Changelogs for versions older than 1.4.0 are not available. You can view the release notes on [GitHub](https://github.com/kit-data-manager/NovaCrate/releases).