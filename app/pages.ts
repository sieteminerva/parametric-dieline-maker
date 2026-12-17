/**
 * Route trees consumed by `AioApp.source.pages`.
 *
 * A node with `builder` + `isRoot` is that component; its `content` is the payload.
 */
import { formFields } from "./form";
function navScroll(selector: string): (e: Event) => void {
  return (e) => {
    e.preventDefault();
    document.querySelector(selector)?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (location.hash !== selector) history.replaceState(null, "", selector);
  };
}
export const pages: Record<string, any> = {
  "home": {
    "nav": {
      content: {
        "a.brand": {
          attrs: { href: "#home" },
          content: {
            "img.logo": {
              attrs: { src: "favicon.svg" },
            }
          },
          onCreated: (el: HTMLElement) => el.addEventListener("click", navScroll("#home")),
        },
        ".navigations": {
          "a.item#title": { attrs: { href: "#title" }, content: "Parametric Dieline Maker", onCreated: (el: HTMLElement) => el.addEventListener("click", navScroll("#home")) },
        }
      }
    },
    "main.page": {
      "content": {
        "div#preview": {
          "builder": "tab",
          "isRoot": true,
          "content": {
            "menu": [
              "Dieline",
              "Info",
              "3D View",
            ],
            "body": [
              {
                "panel": {
                  "title": "Dieline",
                  "description": "Pick a category and model, then press Calculate."
                }
              },
              {
                "panel": {
                  "title": "Info",
                  "description": "Configuration, material and cost of the last result."
                }
              },
              {
                "panel": {
                  "title": "3D View",
                  "description": "Raw geometry returned by the generator."
                }
              }
            ]
          },

          "config": {
            "menuPosition": "top",
            "appearance": "folder",
            "useFooter": true
          },
        },
        "aside": {
          content: {
            "div": {
              "builder": "form",
              isRoot: true,
              "content": formFields,
              "config": {
                "id": "parametric-dieline",
                "buttonText": "Calculate",
                "cascading": true,
                "excludeEmpty": true,
                "resetOnComplete": false
              }
            },
          }
        }
      },

    },
    "footer#copyright": {
      content: `AIO Technology &copy; ${new Date().getFullYear()}`
    },
  }
};

