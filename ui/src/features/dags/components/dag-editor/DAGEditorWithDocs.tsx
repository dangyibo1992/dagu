/**
 * DAGEditorWithDocs component provides a Monaco editor with Schema Documentation sidebar.
 * This is a shared component used by both the editable DAGSpec and readonly DAGSpecReadOnly.
 *
 * @module features/dags/components/dag-editor
 */
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { BookOpen } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { JSONSchema } from '@/lib/schema-utils';
import { Button } from '@/components/ui/button';
import { useDebouncedValue } from '../../../../hooks/useDebouncedValue';
import { useYamlCursorPath } from '../../../../hooks/useYamlCursorPath';
import { docsPathInScope } from './docsPath';
import { EditorSkeleton } from './EditorSkeleton';
import { loadDAGEditor } from './loadDAGEditor';
import type { CursorPosition } from './DAGEditor';
import type { QuickFixSource } from './quickFixProvider';
import type { StepLensSource } from './stepLenses';
import { SchemaDocSidebar } from './SchemaDocSidebar';
import { I18nProps } from '@/i18n/I18nProps';
import { I18nText } from '@/i18n/I18nText';
import { useI18n } from '@/i18n/I18nProvider';
import type { ReferenceEditorState } from '@/features/visual-editor/references/editorState';

const DAGEditor = React.lazy(loadDAGEditor);

/**
 * The bars of the text, while the editor loads and until it first shows. It
 * reads the steps when it renders, so an edit of the loaded editor parses
 * nothing for it.
 */
function LoadingSkeleton({
  text,
  stepLenses,
}: {
  text: string;
  stepLenses?: StepLensSource;
}) {
  const lenses = useMemo(() => stepLenses?.steps(text), [stepLenses, text]);
  return (
    <div className="relative h-full">
      <EditorSkeleton text={text} lenses={lenses} />
    </div>
  );
}

/**
 * Props for the DAGEditorWithDocs component
 */
type DAGEditorWithDocsProps = {
  /** Current YAML content */
  value: string;
  /** Callback function when content changes */
  onChange?: (value?: string) => void;
  /** Whether the editor is in read-only mode */
  readOnly?: boolean;
  /** Additional class name for the container */
  className?: string;
  /** Whether to show the docs toggle button (default: true) */
  showDocsButton?: boolean;
  /** Whether the schema docs show when the user has not chosen yet. */
  defaultDocsOpen?: boolean;
  /** Additional content to render in the header (e.g., save button) */
  headerActions?: React.ReactNode;
  /** Optional document-specific schema */
  schema?: JSONSchema | null;
  /** Stable model URI used for per-document schema association */
  modelUri?: string;
  /** Server-side validation markers forwarded to the editor */
  markers?: import('monaco-editor').editor.IMarkerData[];
  /** The issues behind the markers: the editor offers their quick fixes. */
  quickFixSource?: QuickFixSource;
  /** Receives the Monaco editor after it mounts, and null when it unmounts */
  onEditorMount?: (
    editor: import('monaco-editor').editor.IStandaloneCodeEditor | null
  ) => void;
  /** Scope of the value references for `${...}` completion */
  referenceState?: () => ReferenceEditorState;
  /**
   * The YAML path of the one step that the editor shows (the step scope).
   * The docs follow the cursor inside it, and the step when the cursor is
   * in a line that the scope hides.
   */
  scopePath?: string[] | null;
  /** The saved text: the editor marks the lines that differ from it. */
  changeBaseline?: string;
  /** The lenses above the steps of the whole file. */
  stepLenses?: StepLensSource;
  /**
   * False while a host keeps the editor hidden. The code editor loads and
   * mounts when this first becomes true, then stays mounted. Default: true.
   */
  shown?: boolean;
};

/**
 * DAGEditorWithDocs provides a Monaco YAML editor with an integrated Schema Documentation sidebar.
 * It handles cursor position tracking, YAML path resolution, and sidebar toggle state.
 */
function DAGEditorWithDocs({
  value,
  onChange,
  readOnly = false,
  className,
  showDocsButton = true,
  defaultDocsOpen = true,
  headerActions,
  schema,
  modelUri,
  markers,
  quickFixSource,
  onEditorMount,
  referenceState,
  scopePath,
  changeBaseline,
  stepLenses,
  shown = true,
}: DAGEditorWithDocsProps) {
  const { ts } = useI18n();
  const containerRef = React.useRef<HTMLDivElement>(null);
  const everShown = React.useRef(shown);
  if (shown) everShown.current = true;
  // Schema documentation sidebar state (remembers user preference)
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try {
      const saved = localStorage.getItem('schema-sidebar-open');
      return saved === null ? defaultDocsOpen : saved === 'true';
    } catch {
      return defaultDocsOpen;
    }
  });

  const [cursorPosition, setCursorPosition] = useState<CursorPosition>({
    lineNumber: 1,
    column: 1,
  });

  // Debounce cursor position to avoid too many re-renders
  const debouncedCursorPosition = useDebouncedValue(cursorPosition, 150);

  // Get YAML path from cursor position
  const yamlPathInfo = useYamlCursorPath(
    value,
    debouncedCursorPosition.lineNumber,
    debouncedCursorPosition.column
  );

  const docsPath = useMemo(
    () => docsPathInScope(yamlPathInfo, scopePath),
    [yamlPathInfo, scopePath]
  );

  // Handle cursor position changes from the editor
  const handleCursorPositionChange = useCallback((position: CursorPosition) => {
    setCursorPosition(position);
  }, []);

  // Toggle sidebar and persist preference
  const toggleSidebar = useCallback(() => {
    setSidebarOpen((prev) => {
      const newValue = !prev;
      try {
        localStorage.setItem('schema-sidebar-open', String(newValue));
      } catch {
        // Ignore localStorage errors
      }
      return newValue;
    });
  }, []);

  // Keyboard shortcut for toggling docs sidebar (Ctrl+Shift+D)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.ctrlKey &&
        event.shiftKey &&
        event.key.toLowerCase() === 'd' &&
        !event.isComposing &&
        !event.defaultPrevented &&
        event.target instanceof Node &&
        containerRef.current?.contains(event.target)
      ) {
        event.preventDefault();
        toggleSidebar();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [toggleSidebar]);

  // Show only the path of keys, never a field value or the text of a line.
  const fieldPath = docsPath.segments
    .map(({ key, isArrayIndex }, index) =>
      isArrayIndex ? `[${key}]` : index === 0 ? key : `.${key}`
    )
    .join('');
  const docsControl =
    !showDocsButton && !readOnly ? (
      <Button
        type="button"
        size="xs"
        variant="ghost"
        aria-label={ts('Schema Docs')}
        aria-pressed={sidebarOpen}
        aria-keyshortcuts="Control+Shift+D"
        title={[fieldPath, ts('Toggle Schema Documentation (Ctrl+Shift+D)')]
          .filter(Boolean)
          .join(' · ')}
        data-testid="yaml-field-docs"
        className="min-w-7 max-w-[48%] shrink gap-1.5 px-1.5 font-normal aria-pressed:bg-muted aria-pressed:text-foreground"
        onClick={toggleSidebar}
      >
        <BookOpen aria-hidden />
        <span
          dir="ltr"
          className="hidden truncate font-mono text-[11px] @[25rem]:block"
        >
          {fieldPath || ts('Schema Docs')}
        </span>
      </Button>
    ) : undefined;

  // A hidden skeleton draws no lenses, so it reads no steps.
  const skeleton = (
    <LoadingSkeleton text={value} stepLenses={shown ? stepLenses : undefined} />
  );

  return (
    <div
      ref={containerRef}
      className={cn(
        // The container of the queries below: a query cannot style the
        // element that it measures.
        '@container flex flex-col bg-surface border border-border rounded-lg overflow-hidden min-h-[300px] h-[70vh]',
        className
      )}
    >
      {/* Header with toggle button and optional actions */}
      {(showDocsButton || headerActions) && (
        <div className="flex-shrink-0 flex justify-between items-center p-2 border-b border-border">
          {showDocsButton ? (
            <I18nProps>
              <Button
                variant="secondary"
                size="xs"
                onClick={toggleSidebar}
                title="Toggle Schema Documentation (Ctrl+Shift+D)"
              >
                <BookOpen className="h-3.5 w-3.5" />
                <I18nText text={'Docs'} />
              </Button>
            </I18nProps>
          ) : (
            <div />
          )}
          {headerActions && (
            <div className="flex items-center gap-2">{headerActions}</div>
          )}
        </div>
      )}

      {/* Editor and Sidebar */}
      {/* In a narrow container the docs go under the editor, not beside it. */}
      <div className="flex-1 flex min-h-0 flex-col @[40rem]:flex-row">
        <div className="flex-1 min-w-0 min-h-0">
          <React.Suspense fallback={skeleton}>
            {everShown.current ? (
              <DAGEditor
                docsControl={docsControl}
                value={value}
                readOnly={readOnly}
                lineNumbers={true}
                onChange={readOnly ? undefined : onChange}
                onCursorPositionChange={handleCursorPositionChange}
                modelUri={modelUri}
                schema={schema}
                markers={markers}
                quickFixSource={quickFixSource}
                onEditorMount={onEditorMount}
                referenceState={referenceState}
                changeBaseline={changeBaseline}
                stepLenses={stepLenses}
              />
            ) : (
              skeleton
            )}
          </React.Suspense>
        </div>
        <SchemaDocSidebar
          className="h-2/5 w-full border-l-0 border-t @[40rem]:h-auto @[40rem]:w-80 @[40rem]:border-l @[40rem]:border-t-0"
          isOpen={sidebarOpen}
          onClose={toggleSidebar}
          path={docsPath.path}
          segments={docsPath.segments}
          yamlContent={value}
          schema={schema}
        />
      </div>
    </div>
  );
}

export default DAGEditorWithDocs;
