# Guía: cómo armamos "Lesson Log" (y cómo repetirlo en otras apps)

## 1. Elegir el formato correcto antes de programar
- **APK** = solo Android. **iPhone no instala APK.** Primero preguntar qué teléfono usa la persona.
- **App web instalable (PWA)** = un link que se abre en el navegador y se agrega a la pantalla de inicio.
  Funciona en iPhone y Android, sin tiendas, sin pagar cuentas de desarrollador. Es el punto de partida recomendado.
- Si después se necesita una app "de tienda", el mismo código se empaqueta con **Capacitor** (Android e iOS)
  o como APK con **Bubblewrap/PWABuilder** (Android).

## 2. Las piezas de una PWA (lo mínimo)
| Archivo | Para qué sirve |
|---|---|
| `index.html` | La pantalla |
| `styles.css` | Diseño (claro/oscuro, botones grandes para el pulgar) |
| `app.js` | Lo que pasa al tocar |
| `logic.js` | Cálculos sin pantalla (se pueden probar solos) |
| `db.js` | Guarda datos en el teléfono (IndexedDB) |
| `manifest.webmanifest` | Nombre, ícono y colores al instalar |
| `sw.js` (service worker) | Hace que funcione sin internet |
| `icons/` | Íconos 192, 512 y 180 (iPhone) |

## 3. Reglas aprendidas en iPhone
- Los datos se guardan en el teléfono. Instalada en la pantalla de inicio, Safari no los borra por desuso,
  pero **si se borra la app, se borran los datos** → siempre incluir botón de **respaldo** y recordatorio.
- Abrir siempre desde el ícono (Safari y la app instalada tienen almacenamientos distintos).
- Para compartir archivos o texto se usa `navigator.share` (abre el menú de compartir de iOS).
- Respetar la "zona segura" (notch y barra inferior) con `env(safe-area-inset-*)`.

## 4. Cómo trabajamos Claude + Codex (ChatGPT)
1. **Claude** diseña y programa la app completa, y la prueba con un iPhone emulado (Playwright).
2. **Codex** (en el PC, solo lectura) hace una revisión independiente con un encargo escrito (`REVIEW_BRIEF.md`).
3. Claude revisa cada hallazgo de Codex, aplica los válidos y vuelve a probar.
   En esta app Codex encontró 10 puntos: 8 se corrigieron (respaldo dañado, guardado "todo o nada",
   montos con coma decimal, cambio de moneda con historial, etc.) y 2 eran falsos positivos.

## 5. Dónde publicarla (gratis)
- **GitHub Pages**: repositorio público + Pages activado → link `https://usuario.github.io/app/`.
  El código es público, **los datos no** (quedan en cada teléfono).
- Alternativas: Netlify o Cloudflare Pages (arrastrar la carpeta).

## 6. Repositorios y referencias útiles para próximas apps
- PWA (guía oficial de Google): https://web.dev/learn/pwa
- Documentación de manifest y service workers: https://developer.mozilla.org/docs/Web/Progressive_web_apps
- Workbox (service workers más avanzados): https://github.com/GoogleChrome/workbox
- Dexie.js (IndexedDB más simple, si la app crece): https://github.com/dexie/Dexie.js
- PWABuilder (convertir PWA en APK/tiendas): https://github.com/pwa-builder/PWABuilder
- Capacitor (app nativa iOS/Android con el mismo código): https://github.com/ionic-team/capacitor
- Si algún día hace falta sincronizar entre dispositivos: Supabase (https://github.com/supabase/supabase) o Firebase.

## 7. Checklist para la próxima app
- [ ] ¿Qué teléfono usa? ¿Necesita internet? ¿Quién puede ver/editar los datos?
- [ ] Datos solo en el teléfono + respaldo, o en la nube con cuentas
- [ ] Lógica separada de la pantalla (para probarla sola)
- [ ] Probar en iPhone y Android emulados
- [ ] Revisión independiente de Codex
- [ ] Publicar y probar instalación real en el teléfono

## 8. Leer pantallazos (OCR) dentro de la app
- Usamos **Tesseract.js** (https://github.com/naptha/tesseract.js) copiado dentro de la app (`vendor/ocr`), así funciona sin internet y la imagen no sale del teléfono.
- Truco aprendido: las capturas de bancos tienen letras claras sobre fondo oscuro y montos muy grandes. Se invierten los colores, se pasa a gris y se achica la imagen; si no aparece el monto, se vuelve a leer solo la parte de arriba.
- En iPhone, lo más confiable sigue siendo "Texto en vivo": mantener presionado el texto en Fotos › Copiar, y pegarlo.
- Regla de seguridad: lo leído siempre se propone y la persona confirma; los pagos quedan "por confirmar" hasta verlos en el banco.
