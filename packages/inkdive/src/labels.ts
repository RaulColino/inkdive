/**
 * Every text of the editor that people see or that screen readers read. Texts with a value inside are functions.
 * To add a language, give the whole set this type, so a missing text is a type error.
 */
export interface EditorLabels {
  /** Also shown before the editor starts, and in the page that a server renders. */
  loading: string;

  /** State of saving, in the bottom toolbar. */
  saved: string;
  unsaved: string;
  saving: string;
  conflict: string;
  deleted: string;
  notSaved: string;

  /** The file and the text in the editor both changed. Followed by `useOtherVersion` and `keepMyEdits`. */
  changedElsewhere: string;
  useOtherVersion: string;
  keepMyEdits: string;
  /** The file is gone, but its text is still in the editor. Followed by `saveAgain`. */
  fileDeleted: string;
  saveAgain: string;
  /** Followed by `createFile`. */
  fileMissing: string;
  createFile: string;
  /** `reason` is the message of the error, such as one from your `onSave`. Followed by `tryAgain`. */
  saveFailed: (reason: string) => string;
  tryAgain: string;
  /** Error boundary fallback when the editor throws unexpectedly. */
  editorCrashed: string;
  reloadEditor: string;
  /** For developers who use `sync` without the plugin. */
  syncUnavailable: string;

  /** Name of the text area, for screen readers. */
  documentEditor: string;
  /** Title above a syntax error. Followed by `openSource`. */
  brokenPage: string;
  openSource: string;
  sourceOnly: string;
  mdxSource: string;
  /** Stands for the name of a page that is not a file, above its source. The editor adds `.mdx`. */
  fileName: string;
  /** Goes back from the source to the page. */
  visualEditing: string;

  /** Kinds of block, in the menus. People can also find them by typing part of the name after a slash. */
  body: string;
  heading: (level: number) => string;
  bulletedList: string;
  numberedList: string;
  checklist: string;
  quote: string;
  codeBlock: string;
  divider: string;
  table: string;
  diagram: string;

  /** Name of the bottom toolbar, for screen readers. */
  insertTools: string;
  insertTable: string;
  insertImage: string;
  /** Name of the button that opens the menu of lists, for screen readers. */
  list: string;
  /** Tooltip of the same button. */
  lists: string;
  insertBlock: string;
  /** Heading of the menu that opens after typing a slash. */
  insertBlockHeading: string;
  /** Stands before the slash key in the bottom toolbar. */
  insertHint: string;
  moreTools: string;
  wordCount: (words: number, characters: number) => string;
  undo: string;
  redo: string;

  /** Name of the toolbar beside selected text, for screen readers. */
  formatting: string;
  /** With its shortcut. */
  bold: string;
  /** With its shortcut. */
  italic: string;
  strikethrough: string;
  inlineCode: string;
  link: string;

  /** Names of the six-dot handle, for screen readers. */
  moveBlock: string;
  moveFocusedBlock: string;
  moveSelectedBlocks: string;
  /** Tooltip of the six-dot handle. */
  moveHint: string;
  moveUp: string;
  moveDown: string;

  /** Also the link of a Card. */
  linkDestination: string;
  /** Name of the same field, for screen readers. */
  linkUrl: string;
  linkExample: string;
  imageAddress: string;
  /** Name of the same field, for screen readers. */
  imageUrl: string;
  imageExample: string;
  /** Above the field for a description when an image is inserted by its address. Also the name of the field below every image, for screen readers. */
  imageDescription: string;
  /** Says who the description is for, below its field, when an image is inserted by its address. */
  imageDescriptionHint: string;
  apply: string;
  cancel: string;

  codeLanguage: string;
  /** A code block without a language. */
  plainText: string;
  copyCode: string;
  copied: string;
  /** Code in a new code block. */
  codeExample: string;
  loadingImage: string;
  imageNotFound: (address: string) => string;
  /** Stands in the field below an image while the image has no description, next to a warning sign. */
  imageDescriptionMissing: string;
  /** Stands in the place of an image while it uploads. */
  uploadingImage: string;
  /** `reason` is the message of the error, such as one from your `uploadImage`. Followed by `dismiss`. */
  uploadFailed: (reason: string) => string;
  /** For developers whose `uploadImage` returns no path. Followed by `dismiss`. */
  uploadWithoutPath: string;
  /** The line that an image was uploaded for was deleted meanwhile, or the page was replaced. Followed by `dismiss`. */
  uploadPlaceGone: string;
  /** Takes the message about an upload away. */
  dismiss: string;
  /** Name of the checkbox in a checklist, for screen readers. */
  taskCheckbox: (task: string) => string;
  emptyTaskCheckbox: string;

  componentProperties: string;
  closeProperties: string;
  calloutType: string;
  changeCalloutType: string;
  /** A tab without a name of its own. */
  tab: string;

  /** Parts of the page that are kept as source. */
  frontmatter: string;
  importsAndExports: string;
  mdxExpression: string;
  preservedSource: string;
  customComponent: string;
  editSource: string;

  /** Describes a diagram to people who do not see it. `words` are the ones in the drawing. Without any, `diagram` is used. */
  diagramWith: (words: string) => string;
  emptyDiagram: string;
  drawingDiagram: string;
  /** Shown when the `drawio` option is off. */
  drawioDiagram: string;
  /** Name of the field below a diagram, for screen readers. */
  diagramDescription: string;
  /** Stands in that field while it is empty. A diagram can do without a description. */
  diagramDescriptionHint: string;
  editDiagram: string;
  editDiagramHint: string;
  done: string;
  openingDrawio: string;
  drawioUnreachable: (host: string) => string;
  drawioNotStarted: string;
  drawioNotAnswering: string;
  drawioUnreadable: string;
  /** The error of `drawDiagram` for a diagram without a drawing. The editor itself shows `emptyDiagram`. */
  nothingToDraw: string;
}

export const defaultLabels: EditorLabels = {
  loading: 'Loading',

  saved: 'Saved',
  unsaved: 'Unsaved',
  saving: 'Saving',
  conflict: 'Conflict',
  deleted: 'Deleted',
  notSaved: 'Not saved',

  changedElsewhere: 'This file was changed by something else. Your edits are still here.',
  useOtherVersion: 'Use the other version',
  keepMyEdits: 'Keep my edits',
  fileDeleted: 'This file was deleted or moved. Its text is still here.',
  saveAgain: 'Save it again',
  fileMissing: 'This file does not exist.',
  createFile: 'Create it',
  saveFailed: reason => 'Not saved. ' + reason,
  tryAgain: 'Try again',
  editorCrashed: 'Something went wrong in the editor.',
  reloadEditor: 'Reload editor',
  syncUnavailable: 'File sync is not answering. It needs the Inkdive plugin and only works with the dev server. On a published site, use onSave.',

  documentEditor: 'Document editor',
  brokenPage: 'This page needs a source edit',
  openSource: 'Open MDX source',
  sourceOnly: 'This file needs source editing.',
  mdxSource: 'MDX source',
  fileName: 'page',
  visualEditing: 'Visual editing',

  body: 'Body',
  heading: level => 'Heading ' + level,
  bulletedList: 'Bulleted list',
  numberedList: 'Numbered list',
  checklist: 'Checklist',
  quote: 'Quote',
  codeBlock: 'Code block',
  divider: 'Divider',
  table: 'Table',
  diagram: 'Diagram',

  insertTools: 'Insert tools',
  insertTable: 'Insert table',
  insertImage: 'Insert image',
  list: 'List',
  lists: 'Lists',
  insertBlock: 'Insert block',
  insertBlockHeading: 'INSERT BLOCK',
  insertHint: 'Insert',
  moreTools: 'More tools',
  wordCount: (words, characters) => `${words} words · ${characters.toLocaleString()} characters`,
  undo: 'Undo',
  redo: 'Redo',

  formatting: 'Formatting',
  bold: 'Bold · ⌘B',
  italic: 'Italic · ⌘I',
  strikethrough: 'Strikethrough',
  inlineCode: 'Inline code',
  link: 'Link',

  moveBlock: 'Move block',
  moveFocusedBlock: 'Move focused block',
  moveSelectedBlocks: 'Move selected blocks',
  moveHint: 'Drag to move · click for options',
  moveUp: 'Move up',
  moveDown: 'Move down',

  linkDestination: 'Link destination',
  linkUrl: 'Link URL',
  linkExample: 'https:// or ./page.mdx',
  imageAddress: 'Image path or URL',
  imageUrl: 'Image URL',
  imageExample: './images/example.png',
  imageDescription: 'Description',
  imageDescriptionHint: 'For people who cannot see the image. Optional.',
  apply: 'Apply',
  cancel: 'Cancel',

  codeLanguage: 'Code language',
  plainText: 'Plain text',
  copyCode: 'Copy code',
  copied: 'Copied',
  codeExample: '// Your example',
  loadingImage: 'Loading image…',
  imageNotFound: address => 'Image not found: ' + address,
  imageDescriptionMissing: 'Describe this image for people who cannot see it.',
  uploadingImage: 'Uploading image…',
  uploadFailed: reason => 'Not uploaded. ' + reason,
  uploadWithoutPath: 'Not uploaded. The upload did not return a path.',
  uploadPlaceGone: 'The image was uploaded, but its place in the page is gone. Insert it again.',
  dismiss: 'Dismiss',
  taskCheckbox: task => 'Task item checkbox for ' + task,
  emptyTaskCheckbox: 'Task item checkbox for empty task item',

  componentProperties: 'Component properties',
  closeProperties: 'Close properties',
  calloutType: 'Callout type',
  changeCalloutType: 'Change callout type',
  tab: 'Tab',

  frontmatter: 'Frontmatter',
  importsAndExports: 'Imports & exports',
  mdxExpression: 'MDX expression',
  preservedSource: 'Preserved source',
  customComponent: 'Custom component',
  editSource: 'Edit source',

  diagramWith: words => 'Diagram: ' + words,
  emptyDiagram: 'Empty diagram',
  drawingDiagram: 'Drawing the diagram…',
  drawioDiagram: 'draw.io diagram',
  diagramDescription: 'Description of the diagram',
  diagramDescriptionHint: 'Describe this diagram for people who cannot see it. Optional.',
  editDiagram: 'Edit diagram',
  editDiagramHint: 'Changes appear on the page as you draw.',
  done: 'Done',
  openingDrawio: 'Opening draw.io…',
  drawioUnreachable: host => 'draw.io could not be opened from ' + host + '.',
  drawioNotStarted: 'draw.io did not start.',
  drawioNotAnswering: 'draw.io did not answer.',
  drawioUnreadable: 'draw.io cannot read this diagram.',
  nothingToDraw: 'This diagram is empty.',
};

export const labelsEs: EditorLabels = {
  loading: 'Cargando',

  saved: 'Guardado',
  unsaved: 'Sin guardar',
  saving: 'Guardando',
  conflict: 'Conflicto',
  deleted: 'Eliminado',
  notSaved: 'No se ha guardado',

  changedElsewhere: 'Este archivo ha cambiado fuera del editor. Tus cambios siguen aquí.',
  useOtherVersion: 'Usar la otra versión',
  keepMyEdits: 'Conservar mis cambios',
  fileDeleted: 'Este archivo se ha eliminado o movido. Su texto sigue aquí.',
  saveAgain: 'Guardarlo de nuevo',
  fileMissing: 'Este archivo no existe.',
  createFile: 'Crearlo',
  saveFailed: reason => 'No se ha guardado. ' + reason,
  tryAgain: 'Reintentar',
  editorCrashed: 'Algo ha salido mal en el editor.',
  reloadEditor: 'Recargar el editor',
  syncUnavailable: 'La sincronización de archivos no responde. Necesita el plugin de Inkdive y solo funciona con el servidor de desarrollo. En un sitio publicado, usa onSave.',

  documentEditor: 'Editor del documento',
  brokenPage: 'Hay que corregir el código de esta página',
  openSource: 'Abrir el código MDX',
  sourceOnly: 'Este archivo solo se puede editar como código.',
  mdxSource: 'Código MDX',
  fileName: 'pagina',
  visualEditing: 'Edición visual',

  body: 'Texto normal',
  heading: level => 'Título ' + level,
  bulletedList: 'Lista con viñetas',
  numberedList: 'Lista numerada',
  checklist: 'Lista de tareas',
  quote: 'Cita',
  codeBlock: 'Bloque de código',
  divider: 'Separador',
  table: 'Tabla',
  diagram: 'Diagrama',

  insertTools: 'Herramientas para insertar',
  insertTable: 'Insertar tabla',
  insertImage: 'Insertar imagen',
  list: 'Lista',
  lists: 'Listas',
  insertBlock: 'Insertar bloque',
  insertBlockHeading: 'INSERTAR BLOQUE',
  insertHint: 'Insertar',
  moreTools: 'Más herramientas',
  wordCount: (words, characters) => `${words.toLocaleString('es')} ${words === 1 ? 'palabra' : 'palabras'} · ${characters.toLocaleString('es')} ${characters === 1 ? 'carácter' : 'caracteres'}`,
  undo: 'Deshacer',
  redo: 'Rehacer',

  formatting: 'Formato',
  bold: 'Negrita · ⌘B',
  italic: 'Cursiva · ⌘I',
  strikethrough: 'Tachado',
  inlineCode: 'Código en línea',
  link: 'Enlace',

  moveBlock: 'Mover bloque',
  moveFocusedBlock: 'Mover el bloque actual',
  moveSelectedBlocks: 'Mover los bloques seleccionados',
  moveHint: 'Arrastra para mover · haz clic para ver opciones',
  moveUp: 'Mover arriba',
  moveDown: 'Mover abajo',

  linkDestination: 'Destino del enlace',
  linkUrl: 'URL del enlace',
  linkExample: 'https:// o ./pagina.mdx',
  imageAddress: 'Ruta o URL de la imagen',
  imageUrl: 'URL de la imagen',
  imageExample: './imagenes/ejemplo.png',
  imageDescription: 'Descripción',
  imageDescriptionHint: 'Para quienes no pueden ver la imagen. Opcional.',
  apply: 'Aplicar',
  cancel: 'Cancelar',

  codeLanguage: 'Lenguaje del código',
  plainText: 'Texto sin formato',
  copyCode: 'Copiar código',
  copied: 'Copiado',
  codeExample: '// Tu ejemplo',
  loadingImage: 'Cargando imagen…',
  imageNotFound: address => 'No se encuentra la imagen: ' + address,
  imageDescriptionMissing: 'Describe esta imagen para quienes no pueden verla.',
  uploadingImage: 'Subiendo imagen…',
  uploadFailed: reason => 'No se ha subido. ' + reason,
  uploadWithoutPath: 'No se ha subido. La subida no ha devuelto ninguna ruta.',
  uploadPlaceGone: 'La imagen se ha subido, pero su lugar en la página ya no existe. Insértala de nuevo.',
  dismiss: 'Cerrar',
  taskCheckbox: task => 'Casilla de la tarea: ' + task,
  emptyTaskCheckbox: 'Casilla de una tarea vacía',

  componentProperties: 'Propiedades del componente',
  closeProperties: 'Cerrar propiedades',
  calloutType: 'Tipo de aviso',
  changeCalloutType: 'Cambiar el tipo de aviso',
  tab: 'Pestaña',

  frontmatter: 'Metadatos',
  importsAndExports: 'Importaciones y exportaciones',
  mdxExpression: 'Expresión MDX',
  preservedSource: 'Código original',
  customComponent: 'Componente personalizado',
  editSource: 'Editar código',

  diagramWith: words => 'Diagrama: ' + words,
  emptyDiagram: 'Diagrama vacío',
  drawingDiagram: 'Dibujando el diagrama…',
  drawioDiagram: 'Diagrama de draw.io',
  diagramDescription: 'Descripción del diagrama',
  diagramDescriptionHint: 'Describe este diagrama para quienes no pueden verlo. Opcional.',
  editDiagram: 'Editar diagrama',
  editDiagramHint: 'Los cambios aparecen en la página mientras dibujas.',
  done: 'Listo',
  openingDrawio: 'Abriendo draw.io…',
  drawioUnreachable: host => 'No se ha podido abrir draw.io desde ' + host + '.',
  drawioNotStarted: 'draw.io no se ha iniciado.',
  drawioNotAnswering: 'draw.io no ha respondido.',
  drawioUnreadable: 'draw.io no puede leer este diagrama.',
  nothingToDraw: 'Este diagrama está vacío.',
};

/** Fills in English for the texts that are not given. Functions passed from an `.astro` file arrive as `null`. */
export function resolveLabels(labels: Partial<EditorLabels> = {}): EditorLabels {
  return { ...defaultLabels, ...Object.fromEntries(Object.entries(labels).filter(([, text]) => text != null)) };
}
