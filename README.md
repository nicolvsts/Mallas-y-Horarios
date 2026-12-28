# Planificador Universitario

Aplicación web estática (HTML, CSS y JavaScript puro) pensada para estudiantes universitarios, lista para GitHub Pages.

## Secciones

1. **Inicio** (`index.html`) — Menú principal con acceso a las herramientas.
2. **Malla Interactiva** (`malla.html`) — Plan de estudios de **Ingeniería Civil — Plan 1115 (UTFSM)** organizado horizontalmente por años y semestres (I a XII):
   - Muestra en cada ramo su sigla, nombre, si se imparte en semestre **Impar**, **Par** o **Ambos**, prerrequisitos y créditos (**SCT** / **UTFSM**).
   - Los ramos bloqueados se muestran opacos; al marcar ramos aprobados se iluminan automáticamente los que se desbloquean.
   - Modal de detalle por asignatura con descripción, horas, requisitos y equivalencias.
   - Filtro visual por dictado (*Todos / Impar / Par*) y progreso guardado en `localStorage`.
3. **Mi horario** (`horario.html`) — Creador de cronogramas semanales con asignaturas, paralelos, salas, profesores, temas visuales, detección de topes y exportación a PNG / PDF / JSON.
4. **Calcular promedios** — Próximamente.

## Sitio publicado

https://nicolvsts.github.io/Planificador-Universitario/
