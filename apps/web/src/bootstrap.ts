import type { HttpAccessMode } from "@smart-church/contracts";

type HttpAccessSettings = { mode: HttpAccessMode; httpsOrigin: string | null };

function secureUrl(httpsOrigin: string) {
  return new URL(`${window.location.pathname}${window.location.search}${window.location.hash}`, httpsOrigin).toString();
}

async function startWebApp() {
  if (window.location.protocol === "http:") {
    let settings: HttpAccessSettings | null = null;
    try {
      const response = await fetch("/api/public/http-access", { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(3000) });
      if (response.ok) settings = await response.json() as HttpAccessSettings;
    } catch { /* The sign-in page can still show the API's normal connection error. */ }

    if (settings?.mode === "redirect" && settings.httpsOrigin) {
      window.location.replace(secureUrl(settings.httpsOrigin));
      return;
    }

    if (settings?.mode === "warning") {
      const banner = document.getElementById("http-access-warning");
      if (banner) {
        banner.append(document.createTextNode("This connection is not encrypted. "));
        if (settings.httpsOrigin) {
          const link = document.createElement("a");
          link.href = secureUrl(settings.httpsOrigin);
          link.textContent = "Open the secure HTTPS version";
          banner.append(link);
        } else {
          banner.append(document.createTextNode("Use the secure HTTPS address provided by your administrator."));
        }
        banner.hidden = false;
      }
    }
  }

  await import("./main");
}

// Keep this path independent of React and the rest of the application bundle.
function showStartupError(error: unknown) {
  console.error("Smart Church startup failed", error);
  const language = navigator.language.split("-")[0];
  const messages = {
    en: ["Smart Church couldn’t load", "Check your connection and reload the page. If this keeps happening, contact your administrator.", "Reload page"],
    de: ["Smart Church konnte nicht geladen werden", "Prüfe deine Verbindung und lade die Seite neu. Falls das Problem weiterhin besteht, wende dich an deine Administration.", "Seite neu laden"],
    fr: ["Impossible de charger Smart Church", "Vérifiez votre connexion et rechargez la page. Si le problème persiste, contactez votre administrateur.", "Recharger la page"],
    it: ["Impossibile caricare Smart Church", "Verifica la connessione e ricarica la pagina. Se il problema persiste, contatta il tuo amministratore.", "Ricarica la pagina"],
  };
  const locale = language === "de" || language === "fr" || language === "it" ? language : "en";
  const [title, hint, action] = messages[locale];
  const panel = document.createElement("main");
  panel.lang = locale;
  panel.id = "startup-error";
  panel.setAttribute("role", "alert");
  const heading = document.createElement("h1");
  heading.textContent = title;
  const detail = document.createElement("p");
  detail.textContent = hint;
  const retry = document.createElement("button");
  retry.type = "button";
  retry.textContent = action;
  retry.addEventListener("click", () => window.location.reload());
  panel.append(heading, detail, retry);
  const root = document.getElementById("root");
  if (root) root.replaceChildren(panel);
  else document.body.append(panel);
}

void startWebApp().catch(showStartupError);
