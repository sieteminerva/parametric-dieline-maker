Here is a comprehensive `refactor.md` documentation file that details the architecture shift, the decoupling strategy, the transition away from file-system blockers, and the newly added code analysis capabilities.

---

# Documentation: JSDoc Transformer Architecture Refactoring

This document details the transition of the JSDoc extraction and mutation logic from a tightly coupled **Vite Plugin infrastructure** into a completely decoupled, **purely memory-driven set of utility classes**.

This redesign makes the logic portable enough to run smoothly inside isolated scripts, serverless runtimes, or restrictive environments like **Google Apps Script** where native file-system operations (`fs`, `path`) and module loaders are unavailable or strictly prohibited.

---

## 1. Executive Summary: What Changed?

| Metric / Aspect          | Initial Structure (Vite Plugin Context)                                                                                     | New Refactored Structure                                                                                                             |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Classes**              | `DocsService`, `DocsResolver`, `DocsAnalyzer`, `DocsMirror`, `DocsExport`                                                   | `JsEntry`, `JsDocParser`, `JsDocTransformer`                                                                                         |
| **I/O Dependency**       | Heavily bound to `fs`, `path`, and custom `FileSystem` wrapper classes.                                                     | **Zero structural file I/O operations.** Interacts only with primitive code strings, arrays, and map objects.                        |
| **State & Coupling**     | Classes received instances of each other via constructor injection (e.g., `DocsMirror` depended heavily on `DocsAnalyzer`). | Fully independent, stateless classes featuring static pure functional workers.                                                       |
| **Execution Context**    | Runs as a localized pre-build hook tied to specific node build steps.                                                       | Formats and transforms files progressively via an isolated string-pipeline. Compatible with any JS runtime.                          |
| **Parsing Capabilities** | Detected basic block wrappers and top-level export symbol strings.                                                          | Adds deep class context inspection (**method signatures, parameters, async/generator types, and dynamic template block synthesis**). |

---

## 2. Detailed Breakdown of the Utility Classes

### 📊 Class A: `JsEntry`

- **What it replaced:** `DocsExport` and aspects of `DocsMirror`.
- **What it does:** Acts as the gateway for evaluating top-level modules. It scans file code inputs for globally exposed functions/classes, converts raw blocks into standardized modular exports, and generates code-string manifests for index configurations.
- **Why the changes were made:** In Apps Script, standard ES `export` commands break compiling phases. By isolating the symbol collection process from the translation process, code blocks can first be parsed for structure as globals, handled in an assembly chain, and then optionally translated into common modules or index sheets further down the pipeline.

### 🔍 Class B: `JsDocParser`

- **What it replaced:** `DocsAnalyzer`.
- **What it does:** A completely read-only string layout engine. It uses safe, text-clearing heuristics to strip string literals and comment blocks before using regex rules. This allows it to accurately determine declaration locations, identify structural block classifications, and extract method configurations (**including parameter arrays, async states, and generator variables**) without causing parsing errors.
- **Why the changes were made:** Real-world text scanning often gets tricked by string content or comments that look like keywords (e.g., `const classMsg = "export class X"`). Processing code matches against an erased syntax frame prevents these false positives. Additionally, capturing specific class method metadata enables automated documentation mapping without needing heavy AST dependencies like Babel or Acorn.

### 🛠️ Class C: `JsDocTransformer`

- **What it replaced:** Structural mutator operations inside `DocsMirror`.
- **What it does:** Injects framework metadata seamlessly into code blocks. It normalizes inheritance chains (like resolving `@extends`), enforces dynamic keyword rules (such as custom `@memberof` tags), and features an `injectDocsTemplate()` utility to programmatically stitch multi-line doc strings or structured object trees directly above matching signatures.
- **Why the changes were made:** Decoupled injection ensures that structural modifications remain completely pure. By taking code layout indentation rules directly from the code lines surrounding the target, the tool can insert documentation templates with pixel-perfect alignment, all without touching a storage disk.

---

## 3. Comparative Architecture View

### Initial Pipeline Flow

The original architecture relied on tightly coupled classes passed down through constructors, where each step was forced to perform its own disk operations:

```
[File System] ➔ DocsResolver (Discovers Paths)
                      ↓
               DocsService (Orchestrator) ➔ Passes instances via constructors
                      ↓
               DocsAnalyzer (Reads disk to parse structural blocks)
                      ↓
               DocsMirror (Reads/Writes disk to inject basic tags)
                      ↓
               DocsExport (Reads disk to generate re-export indexes)

```

### New Decoupled Operational Pipeline Flow

The new architecture breaks these steps into distinct, independent phases. File reads and writes are separated entirely from the parsing and transformation steps:

```
 PHASE 1: Loading & Filtering (Handled by your host environment loader)
   ↳ Load file arrays into strings via standard environment tools (e.g., DriveApp or fetch).

 PHASE 2: Symbol Capture & Isolation
   ↳ JsEntry::detectExportSymbols(rawCode)
   ↳ JsEntry::convertGlobalsToExports(rawCode, entries) -> Creates Web-ready code structures

 PHASE 3: In-Memory Analysis
   ↳ JsDocParser::extractClassMethods(code, className) -> Extracts method & parameter arrays

 PHASE 4: Pure Transformation & Synthesis
   ↳ JsDocTransformer::injectDocsTemplate(code, target, template) -> Injects documentation blocks
   ↳ JsDocTransformer::injectMetadata(code, symbol, moduleName, customTag)

 PHASE 5: Output Generation & Packing
   ↳ JsEntry::createIndexFiles(moduleName, description, filesMeta, targetRoot)
   ↳ Returns: Array<{ code: string, path: string }> -> Ready for clean consumption by your writer

```

---

## 4. Key Architectural Design Patterns & Hardening

To make sure this refactored structure remains stable across different production environments, several key edge cases were addressed during the extraction process:

1. **Syntax Framing (No Strings/Comments Interference)**
   `JsDocParser.getCleanSyntaxFrame()` replaces characters inside comments (`//`, `/* */`) and string literals (`` ````,`' '`, `" "`) with empty spaces of identical length. This allows index positions to line up perfectly across both string structures while ensuring regex checks only match active code tokens.
2. **Brace-Balanced Scope Resolution**
   To parse class blocks accurately without an AST library, `extractClassMethods` uses a manual balancing loop. It increments a depth counter for every open brace `{` and decrements it for every close brace `}` within the syntax frame. This ensures it successfully captures the entire class definition while cleanly skipping nested object structures or function bodies inside.
3. **Robust Parameter Breakdown**
   Simple operations like splitting parameters by a comma (`.split(",")`) will fail if the code contains modern JavaScript patterns like destructuring arrays or object assignments with fallback properties (e.g., `function update({ id, name }, limit = 10)`). The parser includes character checks to track open brackets (`[`, `{`) and ensure commas are only split when they appear at the top level of the parameter list.
4. **Pre-Existing JSDoc Prevention**
   When using `injectDocsTemplate` on a method or variable that already has a documentation block directly above it, the transformer identifies the existing comment block. If the space between that block and the declaration consists only of white space, the tool replaces the old documentation instead of stacking duplicates on top of each other.
