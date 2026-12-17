# parametric-dieline-maker

Turn Google Sheets into a High-Performance No-Code Database & Headless REST API
Built with ❤️ for Frontend Engineers, Agencies, and Rapid Prototypers

---

## ⚡ What is this?

Google Sheets CMS is a lightweight, zero-cost, and completely serverless Content Management System built entirely inside Google Workspace. It transforms an ordinary spreadsheet into a structured relational database and exposes it as a blazingly fast JSON API.
If you are a frontend developer, you know the absolute madness of modern web development: framework fatigue, breaking changes, complex database configurations, and hours wasted setting up backend infrastructure just to build a simple application or MVP.
This CMS was built out of that exact frustration. It embraces a beautifully simple philosophy: Everything is just a table. By using Google's multi-billion dollar cloud infrastructure as your database, you can stop fighting backend setup and focus entirely on your frontend user experience. Clients already know how to use Google Sheets, making it the ultimate, zero-training admin panel.

---

## 🚀 How It Works Natively (Zero-Config Architecture)

The system is organized into a clean, modern Inversion of Control (IoC) Service Container Engine. Every piece of data, layout, and operation is centrally managed through a strict separation of concerns, ensuring absolute performance efficiency.

```txt
                  ┌──────────────────────────────────────────────┐
                  │          SYSTEM CONFIG MANIFEST              │
                  │   (Settings, Sheet Layouts, Menu Maps)       │
                  └──────────────────────┬───────────────────────┘
                                         ▼
                  ┌──────────────────────────────────────────────┐
                  │                 APPLOADER                    │
                  │ (Single File Open, 0ms Live Instance Caching)│
                  └──────────────────────┬───────────────────────┘
                                         ▼
                  ┌──────────────────────────────────────────────┐
                  │               MODULELOADER                   │
                  │ (Lazy Getters Dependency Injection Container)│
                  └──────┬───────────────┼───────────────┬───────┘
                         │               │               │
                         ▼               ▼               ▼
                  ┌──────────────┐┌──────────────┐┌──────────────┐
                  │ DATA SERVICE ││ API GATEWAY  ││  UI BUILDER  │
                  │ (Thread-Lock ││ (High-Speed  ││ (Vite Output │
                  │ Mutations)   ││ GViz Engine) ││ Pre-Loading) │
                  └──────────────┘└──────────────┘└──────────────┘
```

- The Core Orchestrator (AppLoader): Handles your infrastructure setup. It opens the spreadsheet exactly once on boot, primes internal reference Map structures, and coordinates your storage components.
- The Data Layers (Accessors): Your properties and metadata components implement strict "Lazy-Loading." They stay entirely idle until called, fetching records in a single network pass and holding them inside server memory to protect against repeated database calls.
- The API Gateway (GvizRepository): Offloads complex data lookups, server-side sorting, and multi-field filtering completely onto Google’s back-end database layout. It streams raw data matrices at pure engine computing speeds.
- The Client Telemetry Debugger: Includes a built-in two-stage logging monitor. It analyzes framework lifecycle operations in real time and bundles detailed diagnostics right into your API responses, projecting an interactive JSON inspection explorer directly into your browser console.

---

## 🎨 Input Configuration (Vite + Semantic UI)

The CMS strips out heavy template frameworks in favor of a customized Vite Compiler Workflow. It bundles, minifies, and inlines entire modular JavaScript and CSS asset payloads into a single, highly condensed server-side HTML scaffold.
When you open a sidebar or modal, the backend secure-packages your heavy layout definitions as an alphanumeric Base64 String Stream, pre-injecting it directly into the frame before rendering. This completely circumvents browser parsing vulnerabilities, avoids separate network handshakes, and serves beautiful Semantic UI input fields instantly with zero post-load loading spinners.

---

## No backend hosting. No server maintenance. No database migrations. No coding required.

Now that this foundational summary is beautifully drafted, what should we build next? Are you ready to map out your automated GasTap testing suite file configurations to ensure your repository structures are fully validated before deployment, or would you like to prepare the production ** Marketplace manifest files**?

---

## ⚡ Ready to give it a try?

Google Sheets CMS transforms an ordinary spreadsheet into a structured database with a blazingly fast JSON REST API — **zero hosting, zero servers, zero cost**. Everything runs inside Google Workspace.

> 📚 **Full documentation:** [wiki/HOME.MD](./wiki/HOME.MD)

---

## ✨ Key Features

| Feature               | Description                                                                    |
| --------------------- | ------------------------------------------------------------------------------ |
| ⚡ **Ultra-Fast**     | Hybrid memory cache + Google Document Cache — sidebar forms open in ~5ms       |
| 📋 **Dynamic Forms**  | Auto-generates Semantic UI data entry forms from your sheet headers            |
| 🌐 **Auto-Translate** | Clones sheets, isolates translatable columns, batch-translates to any language |
| 📁 **File Uploads**   | Drag-and-drop uploads → Google Drive → direct access URLs stored in sheet      |
| 📡 **REST API**       | Full CRUD with pagination, filtering, sorting, and atomic thread-safe locks    |
| 🛠 **Dynamic Menus**  | Data-driven toolbar that shows/hides menu items based on sheet state           |

---

## 🚀 Quick Start

### 1. Copy the Template

> 👉 [**Click here to copy the template**](https://docs.google.com/spreadsheets/d/FILE_ID/copy)

### 2. Run Setup

Open **📂 Google Sheets CMS → ⚠️ SETUP REQUIRED → Click to Configure**

### 3. Start Using

- **📑 Forms → 📝 Input Data** — submit your first record
- **📑 Forms → 🛠️ Input Configuration** — customize form fields
- **⚙️ Settings** — configure API key, translation, upload limits

> 📖 See [Getting Started](./wiki/GETTING_STARTED.MD) for detailed steps.

---

## 📡 REST API (Quick Example)

```bash
# GET — Read data
curl "https://script.google.com/macros/s/{deploymentId}/exec?sheet=Posts"

# POST — Create record
curl -X POST ".../exec?sheet=Posts" \
  -H "Content-Type: application/json" \
  -d '{"action":"create","data":{"Title":"Hello"}}'
```

> 📖 Full API docs: [REST API Reference](./wiki/REST_API.MD) | [Cheat Sheet](./wiki/CHEATSHEET.MD)

---

## 📚 Documentation

| Section                                              | Description                                           |
| ---------------------------------------------------- | ----------------------------------------------------- |
| [Getting Started](./wiki/GETTING_STARTED.MD)         | Copy template, run setup, first form & API call       |
| [Server Architecture](./wiki/SERVER.MD)              | IoC container, services, accessors, builders          |
| [Client Architecture](./wiki/CLIENT.MD)              | MVC controllers, ViewFactory, builders                |
| [Build System](./wiki/BUILD.MD)                      | Vite + apps-script.build.plugin.js pipeline           |
| [REST API](./wiki/REST_API.md)                       | Full API reference: GET/POST, params, error codes     |
| [Translation (i18n)](./wiki/TRANSLATION.MD)          | Auto-translate, language sheets, translatable columns |
| [File Upload](./wiki/FILE_UPLOAD.MD)                 | Drive integration, limits, widget                     |
| [Input Configuration](./wiki/INPUT_CONFIGURATION.MD) | JSON schema for customizing form inputs               |
| [Settings Reference](./wiki/SETTINGS_REFERENCE.MD)   | Every setting explained                               |
| [Deployment](./wiki/DEPLOYMENT.MD)                   | Clasp push, web app deploy, OAuth scopes              |
| [Troubleshooting](./wiki/TROUBLESHOOTING.MD)         | Common issues and fixes                               |

---

## 🏗️ Architecture (Overview)

```
CORE (Code.js)
 ├── AppLoader          ← Spreadsheet cache, settings, properties
 └── ModuleLoader (IoC) ← Lazy-loads all services
      ├── TelemetryService    ← Profiling & client logs
      ├── GUIService          ← Sidebars, modals, menus
      ├── APIService          ← REST API gateway (GViz-powered)
      ├── DataService         ← Sheet CRUD, upserts, metadata
      ├── DiscoveryService    ← Read-only introspection
      ├── TranslationService  ← Google Translate integration
      ├── UploadService       ← Drive file upload
      └── SetupService        ← One-time deployment
```

> 📖 Full architecture: [Server Architecture](./wiki/SERVER.MD) | [Client Architecture](./wiki/CLIENT.MD)

---

## 🚀 Deployment

1. `npm run build` — compile client → server artifacts
2. `clasp push` — upload to Apps Script
3. **Deploy → New deployment → Web App** — get your API URL

> 📖 Full guide: [Deployment](./wiki/DEPLOYMENT.MD)

---

<div align="center">
  <b>No backend. No hosting. No coding required.</b>
</div>
