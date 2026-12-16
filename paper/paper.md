---
# Use plain text in the title; do not use backticks for code formatting.
title: 'NovaCrate: a web-editor for Research Object Crates'
tags:
  - research object crate
  - research data management
  - editor
  - ro-crate
  - archive
authors:
  - name: Christopher Raquet
    orcid:  0009-0003-2196-9187
    equal-contrib: true
    affiliation: 1 # (Multiple affiliations must be quoted)
affiliations:
 - name: Karlsruhe Institute of Technology, Germany
   index: 1
   ror: 04t3en479
date: 2026
bibliography: paper.bib
---

# Summary

Enabling a FAIR exchange of research data is a key concern of open science.
Research Object Crate (RO-Crate) is a packaging format that captures both data
and structured metadata in a single file, supporting the
exchange, reuse, and machine-actionability of scientific data [@soiland-reyes_packaging_2022]. For wide community adoption,
RO-Crates must be tangible for their users, namely researchers, data stewards, and software developers. For this purpose we present
NovaCrate, a web-based tool for creating, editing, and visualizing RO-Crates. In this paper we will give insight
into the architectural design of NovaCrate and give a brief overview of the user interface.


# Statement of need

An RO-Crate is typically represented as a single .zip archive that contains data in the form of files
and folders, including structured metadata organized in one JSON-LD file [@soiland-reyes_packaging_2022]. 
While this structure is inherently accessible to machines, humans struggle to gain
value from the metadata file without further assistance.
We believe that it is crucial for users of the RO-Crate format to be able to understand
and explore the contents and relationships in their RO-Crates through a purpose-built tool.
This enables users to make use of the inherent benefits of RO-Crates outlined above.

NovaCrate allows researchers to directly interact with the metadata of their RO-Crate.
They can inspect how each metadata entity relates to the files and folders in the archive.
The terms used in the metadata are further enriched with helpful comments, and the integrated
validator makes it easy to create valid RO-Crates and follow best practices. NovaCrate enables
developers of RO-Crate workflows and automations to inspect
and validate the inputs and outputs of their software. Data curators can use NovaCrate to
quickly view and understand RO-Crates that have been published in a repository.

# State of the field

There are currently three editors available for working with RO-Crates: 
NovaCrate, Crate-O [@peter_sefton_and_contributors_crate-o_2025], and Describo [@marco_la_rosa_and_contributors_describo_2023], although Describo was discontinued
in 2025.
NovaCrate is the newest addition to the field and was developed from the ground up with portability, usability, and maintainability
as the main focus. The efforts that were
made to achieve all three points are outlined in \autoref{software-design}.

The RO-Crate specification was originally published in 2019. The specification has reached version 1.3.0 at the time of
writing [@sefton_ro-crate_2026]. A rich ecosystem of services and tools has already emerged to support researchers, data
stewards, and software developers, as outlined in the tools list [@noauthor_tools_2026] on the RO-Crate website.
Numerous software packages exist to manipulate RO-Crates programmatically, such as
`ro-crate-java` [@tzochev_ro-crate-java_2026], `ro-crate-js` [@sebastian_ro-crate-js_2026], `ro-crate-py` [@bauer_ro-crate-py_2026], and `ro-crate-rs` [@burridge_ro-crate-rs_2026].
NovaCrate contributes to this ecosystem by providing a GUI that allows users
to directly visualize and interact with the metadata of RO-Crates.

# Software design

The core principles of the software design of NovaCrate are:

- The editor must be usable in all common browser environments.
- The editor should not depend on a specific RO-Crate package.
- The editor should have a high degree of usability.

NovaCrate is internally separated into a backend and frontend,
where the frontend is responsible for providing the editor's UI
functionalities, and the backend is responsible for handling the RO-Crate data and metadata.
The frontend does not need
to know how the backend is implemented, nor where it is executed or how data is exchanged between backend
and frontend. This allows the backend to freely choose the RO-Crate package to use for reading and writing the RO-Crate archives. 
In its current implementation, the backend of NovaCrate runs directly
in the browser in a separate process. Data is stored on the device in the Origin Private File System [@mdn_contributors_origin_2025] of the browser.
Care was taken to only use features that are supported in all modern browsers.
This architecture allows NovaCrate to be adapted to different environments in the future, such as:

- A desktop application with direct manipulation of RO-Crates on the file system.
- An embedded tool in RO-Crate repositories to inspect and possibly manipulate RO-Crates in the repository.
- A standalone web application with a browser-based file system (current implementation).

The frontend of NovaCrate is further divided into a typical Model-View-Controller (MVC) architecture.
The view is built using the component-based frontend library React [@meta_open_source_react_nodate], which
allows declaring reusable components that can be placed anywhere throughout the application. The component library
[shadcn/ui](https://ui.shadcn.com/) was used, which in turn builds on the highly accessible [Radix UI](https://www.radix-ui.com/) component library.
This makes it easy to create an application with a coherent design.

NovaCrate implements its own *actions* system
similar to those seen in popular code IDEs, where actions are centrally defined with name, icon and keyboard shortcut. 
There are matching UI components to place
action buttons in context menus, dropdowns, in the global search as seen in \autoref{fig:global-search},
or anywhere else in the UI. This decision was taken to allow the interface designer to repeat buttons in multiple
places where the user might expect them, without duplicating the logic or design of the button.

![Screenshot of the global search, showing actions\label{fig:global-search}](actions-screenshot.png){ width=50% } 

The frontend of NovaCrate is highly responsive and aims to be usable with little to no introduction. 
Careful and thorough optimization was necessary to make sure the response times of user interface are as minimal
as possible. The efforts are outlined in the bachelor thesis in which NovaCrate
was initially developed [@raquet_design_2024].
The design of the editor is based on best practices established in the books
of Krug [@krug_dont_2014], Valencia [@valencia_designing_2019], and Shneiderman et al. [@shneiderman_designing_2017].
The usability of NovaCrate was tested in a small internal user study as outlined in the bachelor thesis [@raquet_design_2024]. 
The user interface of NovaCrate is shown by example in \autoref{fig:entity-editor}
and \autoref{fig:graph}. 

![Screenshot of the entity editor with an example RO-Crate opened\label{fig:entity-editor}](entity-editor-screenshot.jpg)

Shown in \autoref{fig:entity-editor} is the entity editor, that allows users to inspect and manipulate the metadata
of their RO-Crate through a form-like interface.

![Screenshot of the metadata graph with an example RO-Crate opened\label{fig:graph}](graph-screenshot.png)

Shown in \autoref{fig:graph} is the metadata graph, which also displays the metadata of the RO-Crate, but using
a completely different visualization. Here, the metadata entities are shown as nodes and the references between
metadata entities are shown as edges. Users can see the linked-data graph that their metadata forms with ease.
Users can switch between both visualizations on the fly without needing to
save their changes. Both interfaces were designed in a way that their usage is as intuitive as possible, for example
through the direct manipulation technique. Users can simply use their mouse to e.g. create new references
in the graph, and they can also change all values in the entity editor directly where they are displayed.


Recently an AI Assistant was integrated into NovaCrate which can assist users with inspecting and manipulating
their RO-Crate's data and metadata. Users need to bring an API key for an LLM provider of their choice, with OpenAI, Anthropic,
and OpenRouter APIs currently being supported. 
The AI Assistant can interact with the RO-Crates' contents by reading and writing metadata, calling actions, reading validation results, etc.
Making these functionalities available to the AI assistant took low effort as these functionalities are defined centrally outside of UI components, 
as required by the MVC architectural pattern.

# Research impact statement

To understand the usage of our tools, we record anonymous usage numbers of the [official NovaCrate instance](https://novacrate.datamanager.kit.edu/editor/).
The results are not publicly accessible for privacy reasons. Bots, scrapers, and uptime monitors are automatically 
removed from these statistics on a best-effort basis.

See an excerpt of the results in the table below:

| Metric                                             | Value |
|----------------------------------------------------|------:|
| Unique Users visiting the landing page             |   1070 |
| Unique Users visiting the main menu                |   195 |
| Unique Users actively using the editor             |    71 |
| Total number of sessions in the editor |  179 |
| Chat Messages sent through the AI assistant |  103 |

Data was collected over 30 days, from 18th of October to the 17th of November 2026.
Unique users are estimated by counting unique IP addresses. 
Sessions are counted by the number of times the worker script for the editor was loaded. We assume that it stays in cache for the duration of one working session, e.g. one day of work within NovaCrate.

# AI usage disclosure

Several different AI models were used throughout the more recent development of NovaCrate to aid
with code generation. The general software architecture was designed without AI help.
The core features and the user interface design were also created without AI help.
AI code was always
cautiously reviewed by humans and tested through the extensive test suite included with NovaCrate.

Among the AI models that were used during development are the following:

- DeepSeek v4.1 Flash
- DeepSeek v4 Flash
- GLM v5.3 Flash
- GLM v5.2
- Claude Opus 4.8
- GitHub Copilot

The following models were used for proofreading the contents of this paper:

- DeepSeek v4.1 Flash

The authors retain full responsibility for the results.

# Acknowledgements

We acknowledge the contributions and bug reports
received from the RO-Crate community. NovaCrate is supported by 

- the research program ‘Engineering Digital Futures’ 
of the Helmholtz Association of German Research 
Centers and the Helmholtz Metadata Collaboration Platform (HMC)
- the consortium NFDI-MatWerk, 
funded by the Deutsche Forschungsgemeinschaft (DFG, German Research Foundation) under the National Research 
Data Infrastructure – NFDI 38/1 – project number 460247524


The funders had no role in the design of the software or the writing of this paper.
Numerous people from the department of [Data Exploitation Methods](https://www.scc.kit.edu/en/aboutus/dem.php) at the [Scientific Computing Center](https://www.scc.kit.edu/en/index.php) of [Karlsruhe Institute of Technology](https://www.kit.edu/english/index.php) have played a significant role in the development and dissemination of NovaCrate, including but not limited to (sorted alphabetically) Andreas Pfeil, Gabin Thibaut Oumbe Tekam, Maximilian Inckmann, Rossella Aversa, Sabrine Chelbi (thesis supervisor), Thomas Jejkal (thesis supervisor).

# References
