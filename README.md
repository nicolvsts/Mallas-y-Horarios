# Horario Uni — Creador de Horarios Universitarios

Aplicación web estática (HTML, CSS y JavaScript puro) para crear horarios universitarios estilo cronograma, lista para publicarse gratis en **GitHub Pages**.

## Características

- Agregar asignaturas con **nombre**, **sala**, **paralelo**, **profesor** y **color**.
- Múltiples bloques horarios por asignatura (ideal para ramos que se dictan varios días a la semana, incluso en salas distintas).
- Hacer clic en cualquier espacio vacío de la grilla para agregar una clase en ese día y hora.
- Detección automática de **topes de horario**.
- 3 temas visuales (**Claro**, **Pastel** y **Oscuro**) y 3 estilos de tarjetas (**Suave**, **Borde** y **Sólido**).
- Rango horario configurable y días opcionales (Sábado y Domingo).
- Guardado automático en `localStorage` + exportar/importar respaldo en **JSON**.
- Exportar el horario como **imagen PNG** o **PDF / Imprimir**.

## Cómo subirla a GitHub Pages

1. Crea un repositorio nuevo en GitHub (por ejemplo `horario-uni`).
2. Sube los archivos `index.html`, `styles.css`, `app.js` y `README.md` a la rama `main`:
   ```bash
   git init
   git add .
   git commit -m "Primera versión del creador de horarios"
   git branch -M main
   git remote add origin https://github.com/TU-USUARIO/horario-uni.git
   git push -u origin main
   ```
3. En tu repositorio de GitHub ve a **Settings → Pages**.
4. En **Build and deployment → Source**, elige **Deploy from a branch**.
5. Selecciona la rama **`main`** y carpeta **`/ (root)`**, luego haz clic en **Save**.
6. En 1–2 minutos tu app estará en línea en `https://TU-USUARIO.github.io/horario-uni/`.
