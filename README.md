# Trivia con pulsador

## Instalar (una sola vez)
1. Instalá Node.js (LTS) desde nodejs.org
2. En esta carpeta: `npm install`

## Jugar
1. Doble clic en `INICIAR.bat` (o `npm start`). Si Windows pregunta por el firewall, permití **redes privadas**.
2. En la PC abrí **http://localhost:3000** (Chrome, pantalla completa con F11).
3. Cada jugador escanea **su QR** con la cámara del celu (o escribe la dirección que figura abajo). Mismo WiFi. Al conectarse, su tarjeta se pone verde.
4. ESPACIO para empezar.

## Reglas
- Aparece la pregunta → 1,5 s de "¡ATENTOS!" con pulsadores bloqueados. Si pulsás antes, quedás penalizado 1,5 s.
- 10 segundos para pulsar. El primero que pulsa tiene 5 s para elegir A/B/C en su celu.
- Correcta: **100 + 10 por cada segundo que sobraba**.
- Incorrecta: **−50**, y el rival tiene rebote con las opciones que quedan (vale **50**).
- Si nadie pulsa, se muestra la respuesta y no suma nadie.
- Todo se ajusta arriba de `server.js`.

## Teclado (para probar sin celus)
ESPACIO empezar/siguiente · Q pulsa J1 · P pulsa J2 · 1/2/3 responde · R reinicia

## Preguntas
Archivo `public/preguntas.json`. Se eligen 10 al azar y las opciones se mezclan solas.

```json
{ "pregunta": "¿Qué *fuerza* mantiene a los planetas...?",
  "opciones": ["La gravedad", "El magnetismo", "La fricción"],
  "correcta": 0,
  "imagen": "planetas.jpg",
  "emoji": "🪐" }
```
- `*palabra*` sale en amarillo.
- `imagen`: nombre de un archivo en `public/imagenes/` o una URL. Si está vacío se muestra el `emoji`.
- También podés pegar el JSON desde la pantalla de inicio ("Cargar preguntas").

## MIDI (pulsador físico)
La pantalla escucha cualquier controlador MIDI conectado a la PC (Chrome/Edge, abierta en `localhost`).
Editá `MAPA_MIDI` en `public/pantalla.html`. Por defecto: nota 36 = pulsa J1, 37 = pulsa J2, 40/41/42 = A/B/C.
Para ver qué nota manda cada pad: F12 → Consola.
