"use client";

import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
} from "lucide-react";
import {
  Group,
  type Layout,
  type LayoutChangedMeta,
  Panel,
  type PanelImperativeHandle,
  Separator,
} from "react-resizable-panels";

import CommandPalette from "@/components/CommandPalette";
import Console from "@/components/Console";
import Editor from "@/components/Editor";
import PdfViewer from "@/components/PdfViewer";
import ProjectSwitcher from "@/components/ProjectSwitcher";
import Sidebar from "@/components/Sidebar";
import Topbar from "@/components/Topbar";
import {
  PANEL_COLLAPSE_STORAGE_KEY,
  PANEL_LAYOUT_STORAGE_KEYS,
} from "@/features/workspace/workspace-persistence";
import {
  WorkspaceProvider,
  useWorkspace,
} from "@/features/workspace/WorkspaceProvider";

type PanelLayoutState = Record<string, number>;
type CollapsiblePanelId = "console" | "preview" | "sidebar";
type CollapsedPanelState = Record<CollapsiblePanelId, boolean>;

const HORIZONTAL_PANEL_IDS = ["sidebar", "editor", "preview"];
const VERTICAL_PANEL_IDS = ["sidebar", "editor", "preview"];
const WORKBENCH_PANEL_IDS = ["content", "console"];
const DEFAULT_HORIZONTAL_LAYOUT: PanelLayoutState = {
  editor: 40,
  preview: 38,
  sidebar: 22,
};
const DEFAULT_VERTICAL_LAYOUT: PanelLayoutState = {
  editor: 40,
  preview: 40,
  sidebar: 20,
};
const DEFAULT_WORKBENCH_LAYOUT: PanelLayoutState = {
  console: 24,
  content: 76,
};
const DEFAULT_COLLAPSED_PANELS: CollapsedPanelState = {
  console: false,
  preview: false,
  sidebar: false,
};

function isPanelLayout(
  value: unknown,
  panelIds: readonly string[]
): value is PanelLayoutState {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  return panelIds.every((panelId) => {
    const size = (value as Record<string, unknown>)[panelId];
    return typeof size === "number" && Number.isFinite(size) && size > 0;
  });
}

function isCollapsedPanelState(value: unknown): value is CollapsedPanelState {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  return (["console", "preview", "sidebar"] as const).every(
    (panelId) => typeof (value as Record<string, unknown>)[panelId] === "boolean"
  );
}

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  if (target.isContentEditable) {
    return true;
  }

  const tagName = target.tagName;
  return tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT";
}

function readPersistedPanelLayout(
  storageKey: string,
  panelIds: readonly string[],
  fallback: PanelLayoutState
) {
  if (typeof window === "undefined") {
    return fallback;
  }

  try {
    const rawValue = window.localStorage.getItem(storageKey);

    if (!rawValue) {
      return fallback;
    }

    const parsedValue = JSON.parse(rawValue) as unknown;
    if (!isPanelLayout(parsedValue, panelIds)) {
      return fallback;
    }

    return parsedValue;
  } catch {
    return fallback;
  }
}

function readPersistedCollapsedPanels() {
  if (typeof window === "undefined") {
    return DEFAULT_COLLAPSED_PANELS;
  }

  try {
    const rawValue = window.localStorage.getItem(PANEL_COLLAPSE_STORAGE_KEY);

    if (!rawValue) {
      return DEFAULT_COLLAPSED_PANELS;
    }

    const parsedValue = JSON.parse(rawValue) as unknown;
    if (!isCollapsedPanelState(parsedValue)) {
      return DEFAULT_COLLAPSED_PANELS;
    }

    return parsedValue;
  } catch {
    return DEFAULT_COLLAPSED_PANELS;
  }
}

function writePersistedCollapsedPanels(value: CollapsedPanelState) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(
      PANEL_COLLAPSE_STORAGE_KEY,
      JSON.stringify(value)
    );
  } catch {}
}

function PanelToggleButton({
  ariaLabel,
  icon,
  onClick,
}: {
  ariaLabel: string;
  icon: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      title={ariaLabel}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClick();
      }}
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      className="tf-resize-toggle absolute left-1/2 top-1/2 z-10 flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--tf-border)] bg-[rgba(12,16,22,0.96)] text-[var(--tf-text-soft)] shadow-[0_10px_24px_rgba(0,0,0,0.35)] transition hover:border-[var(--tf-border-strong)] hover:text-[var(--tf-text)]"
    >
      {icon}
    </button>
  );
}

function usePersistedPanelLayout(
  storageKey: string,
  panelIds: readonly string[],
  fallback: PanelLayoutState
) {
  const [layout, setLayout] = useState<PanelLayoutState>(fallback);
  const [layoutKey, setLayoutKey] = useState(`${storageKey}:ssr`);
  const isHydrated = layoutKey.endsWith(":hydrated");

  const hydrateLayout = useEffectEvent(() => {
    setLayout(readPersistedPanelLayout(storageKey, panelIds, fallback));
    setLayoutKey(`${storageKey}:hydrated`);
  });

  useEffect(() => {
    queueMicrotask(() => {
      hydrateLayout();
    });
  }, [fallback, storageKey]);

  function onLayoutChanged(nextLayout: Layout, _meta: LayoutChangedMeta) {
    void _meta;
    if (!isPanelLayout(nextLayout, panelIds)) {
      return;
    }

    setLayout(nextLayout);

    if (!isHydrated) {
      return;
    }

    try {
      window.localStorage.setItem(storageKey, JSON.stringify(nextLayout));
    } catch {}
  }

  return {
    defaultLayout: layout,
    layoutKey,
    onLayoutChanged,
  };
}

function WorkspaceShell() {
  const {
    actions: {
      closeCommandPalette,
      compileProject,
      openCommandPalette,
      refreshFiles,
      saveActiveFile,
      toggleCommandPalette,
    },
    ui: { isCompactLayout },
  } = useWorkspace();
  const horizontalLayout = usePersistedPanelLayout(
    PANEL_LAYOUT_STORAGE_KEYS.horizontal,
    HORIZONTAL_PANEL_IDS,
    DEFAULT_HORIZONTAL_LAYOUT
  );
  const verticalLayout = usePersistedPanelLayout(
    PANEL_LAYOUT_STORAGE_KEYS.vertical,
    VERTICAL_PANEL_IDS,
    DEFAULT_VERTICAL_LAYOUT
  );
  const workbenchLayout = usePersistedPanelLayout(
    PANEL_LAYOUT_STORAGE_KEYS.workbench,
    WORKBENCH_PANEL_IDS,
    DEFAULT_WORKBENCH_LAYOUT
  );
  const panelLayout = useMemo(
    () => (isCompactLayout ? verticalLayout : horizontalLayout),
    [horizontalLayout, isCompactLayout, verticalLayout]
  );
  const sidebarPanelRef = useRef<PanelImperativeHandle | null>(null);
  const previewPanelRef = useRef<PanelImperativeHandle | null>(null);
  const consolePanelRef = useRef<PanelImperativeHandle | null>(null);
  const [collapsedPanels, setCollapsedPanels] = useState<CollapsedPanelState>(
    DEFAULT_COLLAPSED_PANELS
  );
  const [collapsedPanelsHydrated, setCollapsedPanelsHydrated] = useState(false);

  const runHotkeySave = useEffectEvent(() => {
    void saveActiveFile();
  });

  const runHotkeyCompile = useEffectEvent(() => {
    void compileProject();
  });

  const runHotkeyRefresh = useEffectEvent(() => {
    void refreshFiles();
  });

  const runHotkeyTogglePalette = useEffectEvent(() => {
    toggleCommandPalette();
  });

  const runHotkeyOpenFiles = useEffectEvent(() => {
    openCommandPalette("files");
  });

  const runHotkeyClosePalette = useEffectEvent(() => {
    closeCommandPalette();
  });

  function updateCollapsedPanelState(
    panelId: CollapsiblePanelId,
    isCollapsed: boolean
  ) {
    if (!collapsedPanelsHydrated) {
      return;
    }

    setCollapsedPanels((currentValue) => {
      if (currentValue[panelId] === isCollapsed) {
        return currentValue;
      }

      const nextValue = {
        ...currentValue,
        [panelId]: isCollapsed,
      };
      writePersistedCollapsedPanels(nextValue);
      return nextValue;
    });
  }

  function togglePanelCollapse(panelId: CollapsiblePanelId) {
    const panelRef =
      panelId === "sidebar"
        ? sidebarPanelRef
        : panelId === "preview"
          ? previewPanelRef
          : consolePanelRef;
    const panel = panelRef.current;

    if (!panel) {
      return;
    }

    const nextCollapsed = !panel.isCollapsed();
    if (nextCollapsed) {
      panel.collapse();
    } else {
      panel.expand();
    }

    setCollapsedPanels((currentValue) => {
      const nextValue = {
        ...currentValue,
        [panelId]: nextCollapsed,
      };
      writePersistedCollapsedPanels(nextValue);
      return nextValue;
    });
  }

  useEffect(() => {
    const hydrateCollapsedPanels = () => {
      setCollapsedPanels(readPersistedCollapsedPanels());
      setCollapsedPanelsHydrated(true);
    };
    queueMicrotask(hydrateCollapsedPanels);
  }, []);

  useEffect(() => {
    if (!collapsedPanelsHydrated) {
      return;
    }

    const panelBindings: Array<
      [PanelImperativeHandle | null, CollapsiblePanelId]
    > = [
      [sidebarPanelRef.current, "sidebar"],
      [previewPanelRef.current, "preview"],
      [consolePanelRef.current, "console"],
    ];

    panelBindings.forEach(([panel, panelId]) => {
      if (!panel) {
        return;
      }

      const shouldCollapse = collapsedPanels[panelId];
      if (shouldCollapse === panel.isCollapsed()) {
        return;
      }

      if (shouldCollapse) {
        panel.collapse();
      } else {
        panel.expand();
      }
    });
  }, [collapsedPanels, collapsedPanelsHydrated, isCompactLayout, panelLayout.layoutKey]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (isTypingTarget(event.target)) {
        if (event.key === "Escape") {
          runHotkeyClosePalette();
        }

        return;
      }

      const wantsPalette = (event.metaKey || event.ctrlKey) && event.key === "k";
      const wantsFileOpen =
        (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "p";
      const wantsSave = (event.metaKey || event.ctrlKey) && event.key === "s";
      const wantsCompile =
        (event.metaKey || event.ctrlKey) && event.key === "Enter";
      const wantsRefresh =
        (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "r";

      if (wantsPalette) {
        event.preventDefault();
        runHotkeyTogglePalette();
      }

      if (wantsFileOpen) {
        event.preventDefault();
        runHotkeyOpenFiles();
      }

      if (wantsSave) {
        event.preventDefault();
        runHotkeySave();
      }

      if (wantsCompile) {
        event.preventDefault();
        runHotkeyCompile();
      }

      if (wantsRefresh) {
        event.preventDefault();
        runHotkeyRefresh();
      }

      if (event.key === "Escape") {
        runHotkeyClosePalette();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="h-screen overflow-hidden bg-[var(--tf-page)] text-[var(--tf-text)]">
      <CommandPalette />
      <ProjectSwitcher />

      <div className="relative flex h-full flex-col px-2 py-2 md:px-3 md:py-3">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <Topbar />

          <div className="min-h-0 flex-1 pt-1 md:pt-1.5">
            <Group
              key={workbenchLayout.layoutKey}
              id="texforge-shell-workbench"
              orientation="vertical"
              defaultLayout={workbenchLayout.defaultLayout}
              onLayoutChanged={workbenchLayout.onLayoutChanged}
              resizeTargetMinimumSize={{ coarse: 2, fine: 1 }}
              className="h-full gap-2"
            >
              <Panel
                id="content"
                defaultSize="76%"
                minSize="1%"
                className="min-h-0"
              >
                <Group
                  key={panelLayout.layoutKey}
                  id={isCompactLayout ? "texforge-shell-vertical" : "texforge-shell-horizontal"}
                  orientation={isCompactLayout ? "vertical" : "horizontal"}
                  defaultLayout={panelLayout.defaultLayout}
                  onLayoutChanged={panelLayout.onLayoutChanged}
                  resizeTargetMinimumSize={{ coarse: 18, fine: 8 }}
                  className="h-full gap-2"
                >
                  <Panel
                    id="sidebar"
                    panelRef={sidebarPanelRef}
                    defaultSize={isCompactLayout ? "20%" : "22%"}
                    minSize={isCompactLayout ? "10%" : "14%"}
                    collapsible
                    collapsedSize="0%"
                    onResize={(panelSize) => {
                      updateCollapsedPanelState(
                        "sidebar",
                        panelSize.asPercentage <= 0.05
                      );
                    }}
                    className="min-h-0"
                  >
                    <Sidebar />
                  </Panel>

                  <Separator
                    className={`tf-resize-handle shrink-0 rounded-full ${
                      isCompactLayout
                        ? "tf-resize-handle-vertical h-2"
                        : "tf-resize-handle-horizontal hidden w-2 md:block"
                    }`}
                  >
                    {!isCompactLayout ? (
                      <PanelToggleButton
                        ariaLabel={
                          collapsedPanels.sidebar
                            ? "Expand explorer"
                            : "Collapse explorer"
                        }
                        icon={
                          collapsedPanels.sidebar ? (
                            <ChevronRight className="h-3 w-3" />
                          ) : (
                            <ChevronLeft className="h-3 w-3" />
                          )
                        }
                        onClick={() => togglePanelCollapse("sidebar")}
                      />
                    ) : null}
                  </Separator>

                  <Panel
                    id="editor"
                    defaultSize={isCompactLayout ? "40%" : "40%"}
                    minSize={isCompactLayout ? "12%" : "10%"}
                    className="min-h-0"
                  >
                    <Editor />
                  </Panel>

                  <Separator
                    className={`tf-resize-handle shrink-0 rounded-full ${
                      isCompactLayout
                        ? "tf-resize-handle-vertical h-2"
                        : "tf-resize-handle-horizontal hidden w-2 md:block"
                    }`}
                  >
                    {!isCompactLayout ? (
                      <PanelToggleButton
                        ariaLabel={
                          collapsedPanels.preview
                            ? "Expand preview"
                            : "Collapse preview"
                        }
                        icon={
                          collapsedPanels.preview ? (
                            <ChevronLeft className="h-3 w-3" />
                          ) : (
                            <ChevronRight className="h-3 w-3" />
                          )
                        }
                        onClick={() => togglePanelCollapse("preview")}
                      />
                    ) : null}
                  </Separator>

                  <Panel
                    id="preview"
                    panelRef={previewPanelRef}
                    defaultSize={isCompactLayout ? "40%" : "38%"}
                    minSize={isCompactLayout ? "12%" : "10%"}
                    collapsible
                    collapsedSize="0%"
                    onResize={(panelSize) => {
                      updateCollapsedPanelState(
                        "preview",
                        panelSize.asPercentage <= 0.05
                      );
                    }}
                    className="min-h-0"
                  >
                    <PdfViewer />
                  </Panel>
                </Group>
              </Panel>

              <Separator
                className="tf-resize-handle tf-resize-handle-vertical h-2 shrink-0 rounded-full"
              >
                <PanelToggleButton
                  ariaLabel={
                    collapsedPanels.console
                      ? "Expand compile console"
                      : "Collapse compile console"
                  }
                  icon={
                    collapsedPanels.console ? (
                      <ChevronUp className="h-3 w-3" />
                    ) : (
                      <ChevronDown className="h-3 w-3" />
                    )
                  }
                  onClick={() => togglePanelCollapse("console")}
                />
              </Separator>

              <Panel
                id="console"
                panelRef={consolePanelRef}
                defaultSize="24%"
                minSize="1%"
                maxSize="99%"
                collapsible
                collapsedSize="0%"
                onResize={(panelSize) => {
                  updateCollapsedPanelState(
                    "console",
                    panelSize.asPercentage <= 0.05
                  );
                }}
                className="min-h-0"
              >
                <Console />
              </Panel>
            </Group>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <WorkspaceProvider>
      <WorkspaceShell />
    </WorkspaceProvider>
  );
}
