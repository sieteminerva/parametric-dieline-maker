import { AioApp, AppStorage, DOMRenderer } from "@aio-ui/core";
import { SinglePageRouter } from "./router";
import { EventEmitter } from "@aio-ui/event-emitter";
import { HttpService } from "@aio-ui/http-service";

import { components } from "./registry";
import { pages } from "./pages";
import { HomeController } from "./home";

// Base sheets the host links itself — package JS never imports its own CSS.
import "@aio-ui/styles/index.css";
import "@aio-ui/icons/Icons.css";
import "@aio-ui/icons/Flags.css";
import "@aio-ui/skeleton/Skeleton.css";
// @ts-ignore
import "./style.css";

const app = new AioApp({
  container: "#app",
  defaultRoute: "home",
  theme: "default",
  source: { pages },
})
  .registerModule(components)
  .registerModule(SinglePageRouter)
  .registerModule(DOMRenderer)
  .registerModule(AppStorage, { driver: globalThis.localStorage })
  .registerModule(EventEmitter)
  .registerModule(HttpService, {
    url: import.meta.env.VITE_DEPLOYMENT_URL || "https://script.google.com/macros/s/AKfycbzret0EfXwmU4Ey3BE7jcpe2C-OjWcOYiFb2m7mHGxNI5b5-36jGeTdrPoHkGqyXL9MlQ/exec",
    timeout: 30000,
  })
  .registerPage("home", HomeController);

await app.render();
