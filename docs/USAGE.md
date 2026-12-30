# Guía de uso

Esta guía cubre el flujo completo: diseñar, asignar capas, previsualizar, calibrar y enviar un trabajo a una máquina GRBL.

> Atajos completos en el [README](../README.md#️-atajos-principales).

## Requisitos del sistema

- **Al menos una fuente instalada.** Chromium (el motor de Electron) necesita
  una fuente para abrir la ventana. Si no encuentra ninguna, antes cerraba el
  proceso de golpe; ahora OpenBurn lo detecta y **se reinicia una vez** usando la
  Inter que lleva incluida, y después ofrece el aviso *No fonts found* si eso
  tampoco basta. En Linux, instalar `fontconfig` con un juego básico de fuentes
  (p. ej. `dejavu-sans-fonts` o `google-noto-sans-fonts`) evita el reinicio
  extra. El arreglo deja sus ficheros en `$TMPDIR/openburn-fonts` y
  `$TMPDIR/openburn-fontconfig.conf`; se pueden borrar en cualquier momento.

---

## 1. Workspace

- **Cama**: tamaño configurable en *Settings → Workspace* (mm o pulgadas). El origen se dibuja en la esquina superior izquierda del lienzo.
- **Reglas**: bandas fijas en los bordes superior e izquierdo que siguen el zoom y el paneo (incluidas coordenadas negativas). El origen de la cama queda marcado en ámbar y el puntero resalta su posición en ambas reglas.
- **Medida en vivo**: al mover, escalar o rotar una selección aparece un recuadro con `W × H`, `ΔX`/`ΔY`, el ángulo y, si es una línea, su longitud.
- **Grid y snap**: toggles en la barra de estado. El tamaño de grid se cambia en *Settings*.
- **Zoom**: rueda del ratón, botones de la esquina inferior derecha, `Ctrl+0` (página), `Ctrl+Shift+A` (selección) y `+` / `-`.
- **Paneo**: `Espacio` + arrastrar o botón central del ratón.
- **Drag & drop**: arrastra uno o varios archivos al lienzo. Los `.obrn`/`.lbrn2`
  se abren como proyecto (con confirmación si hay cambios sin guardar) y los
  `.svg`, `.dxf` e imágenes se importan en la capa activa, en el punto donde los
  sueltes. Una capa en modo Image se crea o reutiliza automáticamente para
  imágenes.

---

## 2. Crear y editar

| Herramienta | Atajo | Nota |
| --- | --- | --- |
| Seleccionar | `S` | Mover/escalar/rotar con controles |
| Nodos | `N` | Requiere un trazado; edita anclas y asas |
| Línea | `L` | Arrastrar de inicio a fin |
| Rectángulo | `R` | `Shift` mantiene proporciones |
| Rect. redondeado | — | Radio fijo inicial de 3 mm |
| Elipse | `E` | Arrastrar desde la esquina |
| Polígono | `P` | Lados configurables (por defecto 6) |
| Texto | `T` | Clic y escribe; `Esc` termina |
| Medir | `M` | Muestra la longitud en la barra de estado |

- **Booleanos**: selecciona 2+ formas y usa los botones de unión/resta/intersección/exclusión o *Tools*.
- **Campos numéricos**: *Shape Properties* y la barra superior permiten escribir `X`, `Y`, `W`, `H` y el ángulo. `X`/`Y` son la esquina superior izquierda del bounding box de la selección y `W`/`H` su tamaño visible, también con objetos rotados. El valor se aplica con `Enter` o al salir del campo solo si lo has modificado; enfocar o repasar los campos no cambia el tamaño.
- **Candado de proporción**: el botón junto a `W`/`H` (el mismo en la barra superior y en *Shape Properties*) mantiene la relación de aspecto, tanto al escribir un valor como al arrastrar una esquina. Con el candado activo, `Shift` en una esquina estira libremente; con el candado desactivado, `Shift` fuerza la proporción.
- **Offset**: *Tools → Offset Shapes…*; positivo expande, negativo contrae.
- **Arrays**: *Tools → Grid Array…* / *Circular Array…*.
- **Nodos**: convierte primero con *Tools → Convert to Path*, activa `N` y:
  - arrastra un **ancla** (círculo) para mover el punto;
  - arrastra un **asa** (cuadrado) para curvar el segmento; con el nodo `Symmetric` las dos asas se mueven juntas, con `Smooth` se mantienen colineales y con `Shift+Alt` al arrastrar un asa se rompe esa dependencia;
  - **doble clic sobre un segmento** añade un nodo en ese punto (la curva no cambia de forma);
  - `Del`/`Backspace` borra **solo los nodos seleccionados**; con la herramienta de nodos activa y nada seleccionado, `Del` borra el objeto entero como siempre;
  - clic en un ancla la selecciona; `Shift+clic` añade a la selección; `Ctrl+A` selecciona todos los nodos;
  - *Tools* ofrece **Node → Corner / Smooth / Symmetric** y **Segment → Line / Curve** para el nodo o segmento seleccionado.
  - Al arrastrar un ancla se aplica el snapping activo, así que dos nodos distintos pueden quedar exactamente encima.
- **Snapping**: el botón *Snap* de la barra de estado activa o desactiva la captura y el botón `▾` (o clic derecho) abre sus opciones:
  - **Grid**: puntos de la rejilla (espaciado configurable).
  - **Objects**: vértices, centros y puntos medios de otras formas. Al mover una selección se enganchan sus bordes y su centro, con una guía roja que muestra la alineación.
  - **Intersections**: cruces entre los bordes de las formas.
  - **Capture**: radio en píxeles de pantalla (constante con el zoom, como LightBurn).
  - El radio y las opciones se guardan entre sesiones (`openburn.snap`).
- **Texto a contornos**: *Tools → Convert to Path* sobre un texto. Usa la fuente que tenga el objeto si está instalada en el sistema; si no, cae a la Inter incluida y la barra de estado lo indica.
- **Tabs**: *Tools → Add Tabs…* deja huecos en el contorno para que la pieza no se suelte. Usa modo **Line**.

---

## 3. Capas y ajustes de corte

Cada color de la paleta es una capa (C00, C01, …).

- Haz clic en un swatch para activar la capa; con una selección, el color se aplica a las formas.
- En **Cuts / Layers**:
  - **Mode**: `Line` (contorno), `Fill` (relleno por scanlines), `Offset Fill` (relleno concéntrico), `Image` (raster).
  - **Spd/Pwr** editable en la fila; **Output** (salida al láser), **Show** (visibilidad) y **Air** (air assist).
  - Campos rápidos de la capa activa: **Passes**, **Speed**, **Power Max**, **Power Min** e **Interval**.
  - Botones ↑/↓ para reordenar, **Copy/Paste** de ajustes y **Sort** (graba primero, corta al final).
  - Clic derecho en la cabecera: activar/desactivar todas, mostrar/ocultar todas, invertir, air assist, `Sort Cuts Last` y columnas visibles.
  - Clic derecho en una capa: aislar salida/visibilidad, **Select all shapes**, **Flash**, copiar/pegar ajustes y borrar.
- Doble clic en una fila abre el **Cut Settings Editor** con pestañas **Common** y **Advanced**:
  - **Common**: intervalo, líneas por pulgada, Z offset, Z step, kerf, perforación (Cut/Skip), bi-direccional, cross-hatch, overscan, ángulo de scan, fill grouping, image mode (Threshold/Ordered/Atkinson/Dither/Stucki/Jarvis/Newsprint/Halftone/Sketch/Grayscale), DPI, dot width, negative…
  - **Advanced**: pausas de inicio/fin, Cut Through, overcut, Lead-In/Lead-Out (longitud, ángulo, línea/arco), ramp length, flood fill y pass-through.
- **Material Library** (panel derecho): presets rápidos de velocidad/potencia.

> El orden de las capas en la lista es el orden de ejecución: graba primero y corta al final.

---

## 4. Preview y GCode

- **Preview** (`Alt+P`) abre la simulación: trayectorias por capa, recorridos, cabeza láser, tiempo estimado y longitud de corte.
- Las **imágenes en modo Image** se muestran como una **textura raster** que representa exactamente lo que quema el láser (potencia por punto, incluido el dithering), revelada fila a fila a medida que avanza la animación; antes de grabarse se insinúa atenuada para ubicar la imagen en la cama. El zoom mantiene los trazos vectoriales nítidos y las imágenes se pixelan de forma natural, como LightBurn.
- Controles: play/pausa, scrub, velocidad (1×–60×), mostrar *travel*. Con **Travel** activo se dibuja el recorrido completo de la máquina entre cortes y la cabeza lo recorre durante la animación, igual que en LightBurn.
- **Send to laser** envía el plan si hay una máquina conectada.
- *File → Export GCode…* (`Ctrl+E`) guarda un `.nc`.
- **Optimization Settings** (botón en *Cuts / Layers* o en el panel *Laser*): activa/desactiva el planificador y ajusta **Order by** (Layer/Group/Priority), **Direction order**, corte de formas interiores primero, reducción de viajes, dirección y cambios de dirección, mejor punto de inicio, esquinas preferidas y eliminación de líneas solapadas.

> El GCode usa `G21/G90`, `M3`/`M4`, `M5` entre desplazamientos y `M2` al final. El origen (cualquiera de las cuatro esquinas de la cama: bottom-left, top-left, bottom-right, top-right) se elige en *Settings → Machine → Origin*.

---

## 5. Conectar una máquina GRBL

1. Panel **Laser** → **Port**:
   - **Ask on connect…**: al conectar, la app de escritorio muestra los puertos
     serie reales (`/dev/ttyUSB0`, `COM3`, `/dev/cu.usbserial-…`) con el puerto USB
     preseleccionado y descrito por su chip (p. ej. `CH340 USB serial (QinHeng) ·
     1a86:7523`). Los puertos integrados de la placa base (`/dev/ttyS0`–`ttyS31`)
     se ocultan tras **Show N built-in ports**: casi nunca son un láser.
   - **Simulator (demo)**: no requiere hardware; simula estados, oks y tiempos.
   - Los puertos ya autorizados aparecen en la lista con su nombre.
2. Pulsa **Connect**. El panel muestra el puerto conectado; **Disconnect** lo
   libera para que otra aplicación pueda usarlo.
3. Verás estado (`Idle`, `Run`, `Hold`, `Alarm`), `MPos`, feed y spindle.

#### Firmware
**Settings → Machine (GRBL) → Firmware** elige el dialecto del controlador:

- **Auto-detect** (por defecto): al conectar envía `$I`. Si responde `[XTool …]`
  usa el juego de comandos xTool; si responde `[VER:…]`, no responde o la placa se
  reinicia al abrir el puerto, se comporta como GRBL estándar.
- **GRBL**: comportamiento GRBL de siempre, sin enviar `$I`.
- **xTool (D1 and similar)**: fuerza el dialecto xTool. Para el xTool D1 usa
  **Baud 230400**.

### Trabajo
- **Frame**: mueve el cabezal alrededor de la selección (láser apagado, `S0`).
- **Start**: genera el plan y lo transmite con control de flujo.
- **Pause/Resume**: `!` / `~` (feed hold).
- **Stop**: feed hold + soft reset (`Ctrl+X`), limpia la cola.
- **Cut selected graphics**: envía solo la selección.

### Move
- Jog por pasos (`$J`), **Home** (`$H`), **Unlock** (`$X`), **Origin** (`G10 L20 P1 X0 Y0`).
- En máquinas xTool el jog se envía como `G91` / `G1 … S0` / `G90` / `M2`, porque
  ese firmware ignora `$J` y solo ejecuta el movimiento al recibir `M2`.
- Ajusta **Step** y **Feed**.

### Consola y macros
- La consola muestra comandos enviados/recibidos. Envía comandos manuales (solo con la máquina conectada e inactiva).
- Botones rápidos: `?`, `$X`, `$H`, `$G`, `$$`, `M5`.
- **Macros**: crea, edita y ejecuta secuencias de GCode. Se guardan en `localStorage`.

### Seguridad
- El láser puede encenderse durante un trabajo. Usa gafas adecuadas, ventilación y supervisión.
- El simulador es la forma recomendada de probar el flujo antes de conectar hardware.

---

## 6. Tests de calibración

### Material Test
*Tools → Material Test…*

- Potencia mín/máx/pasos y velocidad mín/máx/pasos.
- Crea una matriz de celdas (potencia × velocidad) en la capa activa.
- Por defecto cada celda lleva un **override** de velocidad/potencia; el resto de la capa no se altera.
- Opción **Create one sublayer per cell**: crea una capa real por celda (nombre `C00 P40 S50`), con velocidad y potencia en sus ajustes. Útil para conservar ambos valores al exportar a LightBurn y para ajustar cada celda desde *Cuts / Layers*.
- Las etiquetas (`S…/P…`) y la cabecera van a una capa **NOTES** con *Output* desactivado: se ven en el editor pero **no se graban**.
- Al seleccionar el test, *Shape Properties* muestra *“N cut overrides”* y un botón **Clear**.

### Interval Test
*Tools → Interval Test…*: parches de relleno con intervalos crecientes para encontrar el espaciado óptimo.

### Focus Test (eje Z)
*Tools → Focus Test…*

1. Activa **Settings → Machine → Z axis installed** e indica el **Z feed** (mm/min).
2. Define el rango Z (por ejemplo `-2` a `+2` mm), número de pasos, largo de línea y líneas por paso.
3. Pulsa **Create focus ramp**: se crea una rampa de líneas paralelas, cada grupo con su propio `zOffset`.
4. Genera el GCode/Preview: aparecen los `G1 Z…` antes de cada grupo y un retorno a `Z0` al final.
5. Corta en un material de prueba y elige la fila con la línea más fina y oscura. Ese Z es tu foco.

Los valores de Z también se pueden fijar por objeto en **Shape Properties → Z offset** cuando el eje Z está activado.

![Focus Test](screenshots/focus-test.png)

### Kerf Test
*Tools → Kerf Test…*

1. Elige el método:
   - **Slot**: corta una ranura rectangular de ancho nominal (p. ej. 1 mm) y largo conocido.
   - **Line span**: corta N líneas verticales separadas una distancia fija y mide de borde exterior a borde exterior (más preciso con calibre).
2. El patrón se crea con **kerf 0** y etiquetas en la capa `NOTES`.
3. Córtalo y mide:
   - Slot → ancho real de la ranura.
   - Span → distancia entre el borde exterior de la primera y la última línea.
4. Introduce la medida en el mismo diálogo. OpenBurn calcula:
   - **Slot**: **offset** = (nominal − medido) / 2. Si la ranura sale más ancha que lo nominal, el offset es negativo (contrae el contorno).
   - **Line span**: **full kerf** = medido − span nominal; **offset** = full kerf / 2, con signo según el objetivo:
     - **Outer parts (+)** expande el contorno (piezas exteriores).
     - **Holes / slots (−)** contrae el contorno (agujeros).
5. Pulsa **Apply to active layer**. Si seleccionas un material de la biblioteca, también actualiza su kerf.
6. Para una capa con agujeros y piezas exteriores, duplica la capa y usa offsets opuestos.

![Kerf Test](screenshots/kerf-test.png)

### Kerf, ángulo y scan offset
En *Cuts / Layers → (editar capa)*:

- **Kerf** (solo Line): compensa el ancho del haz. Positivo expande los contornos cerrados (piezas exteriores), negativo los contrae (agujeros/ranuras). Ej.: con un ancho de haz de 0,2 mm usa `+0.1` para piezas y `-0.1` para agujeros.
- **Angle** (Fill/Image): dirección del relleno en grados (`0` horizontal, `45` diagonal).
- **Cross-hatch**: añade una segunda pasada a `angle + 90°` para rellenos cruzados.
- **Scan offset**: desplaza las líneas de scan a lo largo de su dirección para compensar el retardo del láser.

### Biblioteca de materiales
*Window → Material Library* (panel derecho):

- Selecciona un material, edita sus valores (incluido **kerf**) y pulsa **Apply to layer**.
- **Save layer** añade la capa activa como material nuevo.
- **Delete** elimina el material seleccionado.
- El **Kerf Test** puede guardar el offset medido directamente en el material seleccionado.
- Los cambios se guardan automáticamente en el navegador/equipo (`localStorage`).

---

## 7. Imágenes

### Importar
*File → Import…* acepta PNG/JPG/GIF/BMP/WebP.

### Adjust Image
*Tools → Adjust Image…*

- Brillo, contraste, gamma, **niveles** (punto negro/blanco) y **curva de tonos** (clic para añadir puntos, arrastra para mover, doble clic para quitarlos).
- Umbral e invertir.
- Previsualización en escala de grises (lo que verá el láser).
- Los ajustes se guardan en el objeto y se aplican en Preview y GCode sin modificar el archivo original.

Para grabar una imagen, la capa debe estar en modo **Image**, con intervalo/potencia/dither adecuados. Al pegar o importar una imagen, OpenBurn la coloca automáticamente en una capa **Image** (reutiliza una existente o crea `C00`, `C01`…), así que ya aparece en la Preview y se graba sin pasos manuales.

### Trace Image
*Tools → Trace Image…*

- **Monochrome**: umbral + contornos.
- **Colour**: cuantización a N colores, con opción **Split colours into separate layers** (crea una capa `Trace #RRGGBB` por color).
- **Preview** en vivo antes de aplicar; se actualiza al cambiar los ajustes.
- Ajusta *path omit* para descartar detalles pequeños.
- El resultado se añade en la capa activa, ajustado al rectángulo de la imagen; la imagen original se conserva.
- Si no te gusta el resultado, `Ctrl+Z` y prueba otro umbral/detalle.

### Apply Mask to Image
*Tools → Apply Mask to Image*

- Selecciona **una imagen** y **una o más formas cerradas** y aplícalo: la imagen queda recortada a la intersección con la máscara.
- La forma de máscara se consume y la imagen enmascarada reemplaza a la original (se conservan capa y ajustes de imagen).

---

## 8. LightBurn: abrir y exportar

### Abrir un proyecto
- *File → Open LightBurn Project…* o *File → Open…* con un `.lbrn`/`.lbrn2`.
- Se importan capas, geometría, texto editable, bitmaps y ajustes de corte.
- El texto se importa como **objeto de texto editable**: doble clic sobre él y escribe. La fuente, el tamaño y la alineación salen del archivo; si la fuente no está instalada, la vista previa usa Inter y la barra de estado lo avisa.
- La vista se ajusta al contenido; el nombre del archivo se usa como nombre del documento.

### Exportar
- *File → Export LightBurn (.lbrn)…* — XML legado, fácil de inspeccionar.
- *File → Export LightBurn 2 (.lbrn2)…* — formato compacto actual.
- El texto se exporta como contornos; las imágenes como `Bitmap`.
- Revisa la barra de estado: muestra número de formas y avisos (p. ej., imágenes rotadas).

Detalles técnicos y limitaciones: [FILE-FORMATS.md](FILE-FORMATS.md).

---

## 9. Portapapeles

- **Dentro de OpenBurn**: `Ctrl+C` / `Ctrl+X` / `Ctrl+V` copian y pegan formas; `Alt+V` pega en su sitio (misma posición original).
- **Desde otros programas**: `Ctrl+V` pega:
  - **texto** como un `Textbox` en el centro de la vista,
  - **SVG** (texto, HTML con `<svg>`, o el formato vectorial comprimido de **Inkscape**) como vectores editables,
  - **imágenes** (PNG/JPG) como raster.
- Cuando el portapapeles trae un vector **y** una miniatura raster a la vez (caso típico de Inkscape), tiene prioridad el vector.
- Electron 45+ expone los formatos propios de cada sistema (Inkscape en Linux/macOS/Windows) bajo `electron application/osclipboard;format="…"`; OpenBurn los detecta y decodifica el SVG en UTF-8, UTF-16LE, gzip, zlib o deflate, así que el pegado funciona igual en las tres plataformas.
- Las **imágenes** pegadas o importadas van a una capa en modo **Image** (se reutiliza una existente o se crea `C00`, `C01`…), como LightBurn; de ese modo aparecen en la Preview y se graban sin cambiar la capa a mano.
- Los SVG pegados/importados se convierten a **solo trazo** (se descarta el relleno original) y se colorean con la capa activa, como el modo *Line* de LightBurn.
- El tamaño físico se respeta: un objeto de 50 mm en Inkscape se pega midiendo 50 mm (se normalizan las unidades `mm`/`cm`/`in`/`pt`, también en el atributo `style`). La barra de estado muestra el tamaño importado.
- El **texto se traza automáticamente** al generar Preview/GCode con la fuente instalada; si el sistema no la tiene, usa la Inter incluida y avisa. No hace falta convertir a trazado.
- En modo **Fill** se respetan los agujeros de las letras y de cualquier vector (regla *even-odd*): se rellena la silueta y queda en blanco el interior de "e", "o", "a", etc. Un path con subpaths anidados (un rectángulo con vectores dentro) se rellena alternando exterior/interior, igual que en LightBurn.
- Si hay formas en el portapapeles interno y quieres pegar lo del sistema, usa **`Ctrl+Shift+V`**, **Edit → Paste from Clipboard** o el menú contextual → *Paste from clipboard*.
- **Todos los "Paste" se comportan igual**: si el portapapeles interno tiene contenido lo pegan; si está vacío, leen el portapapeles del sistema. Esto aplica a `Ctrl+V`, el botón de la barra, **Edit → Paste / Paste in Place** y el menú contextual del lienzo.
- **Clic derecho en el lienzo** abre un menú con Cut / Copy / Paste / Paste in place / Paste from clipboard / Duplicate / Delete / Select all.
- **Clic derecho en campos de texto** (consola, ajustes) abre el menú nativo con Undo / Redo / Cut / Copy / Paste / Select all.
- En macOS/Linux, el menú de edición nativo de Electron garantiza los atajos `Cmd/Ctrl+C/V/X` en todos los campos.

## 10. Guardar

| Formato | Uso |
| --- | --- |
| `.obrn` | Proyecto nativo OpenBurn (JSON versionado) |
| `.ovbrn` | Proyecto nativo legado (solo lectura) |
| `.lbrn` / `.lbrn2` | Intercambio con LightBurn |
| `.nc` | GCode para GRBL |
| `.svg` | Intercambio vectorial |

`Ctrl+S` guarda el proyecto nativo `.obrn`. `Ctrl+Shift+S` guarda como.

### Autoguardado y recuperación
- Mientras hay cambios sin guardar, OpenBurn escribe un borrador en el perfil de
  la app (2 s tras el último cambio, como máximo cada 30 s). Al guardar o cerrar
  limpio, el borrador se elimina.
- Si la app se cierra de golpe, al volver a abrir aparece **Recover Unsaved
  Work** con la fecha del borrador: *Recover* restaura el diseño como cambios sin
  guardar y *Discard* lo borra.
- New, Open, Open Recent y soltar un proyecto piden **Guardar / Descartar /
  Cancelar** si el documento está sucio.

### Archivos recientes y bienvenida
- Al abrir y guardar proyectos se recuerdan hasta 10 rutas. Están en
  *File → Open Recent* (con *Clear Recent Files*).
- Si arrancas sin documento verás la pantalla de bienvenida con New Design,
  Open Project y la lista de recientes.

---

## 11. Problemas comunes

| Síntoma | Solución |
| --- | --- |
| No aparece el puerto serie | Usa Chrome/Electron actualizado; concede permiso Web Serial; o usa el simulador |
| El trabajo no sale | Verifica *Output* en la capa, geometría y que el dispositivo esté conectado |
| El texto no se corta | Convierte a trazado (*Tools → Convert to Path*) |
| El test de material no corta etiquetas | Es intencional: están en la capa `NOTES` sin salida |
| El `.lbrn2` no abre en LightBurn | Revisa la versión y abre un issue con el archivo de ejemplo |
| La imagen sale muy grande | Revisa el tamaño de la cama y el DPI/intervalo de la capa |

---

## 12. Flujo recomendado

1. Diseña o importa (SVG/DXF/LightBurn).
2. Asigna capas y ajustes.
3. Calibra con **Material Test** / **Interval Test** si es un material nuevo.
4. **Preview** para validar trayectorias y tiempos.
5. **Frame** en la máquina.
6. **Start** y supervisa.
7. Guarda el proyecto y el GCode para repetir.
