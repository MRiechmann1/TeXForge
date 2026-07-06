"use client";

import { useEffect, useEffectEvent, useMemo, useState } from "react";
import {
  Group,
  type Layout,
  type LayoutChangedMeta,
  Panel,
  Separator,
} from "react-resizable-panels";

import CommandPalette from "@/components/CommandPalette";
import Console from "@/components/Console";
import Editor from "@/components/Editor";
import PdfViewer from "@/components/PdfViewer";
import ProjectSwitcher from "@/components/ProjectSwitcher";
import Sidebar from "@/components/Sidebar";
import Topbar from "@/components/Topbar";
import { PANEL_LAYOUT_STORAGE_KEYS } from "@/features/workspace/workspace-persistence";
import {
  WorkspaceProvider,
  useWorkspace,
} from "@/features/workspace/WorkspaceProvider";

type PanelLayoutState = Record<string, number>;

const HORIZONTAL_PANEL_IDS = ["sidebar", "editor", "preview"];
const VERTICAL_PANEL_IDS = ["sidebar", "editor", "preview"];
const WORKBENCH_PANEL_IDS = ["content", "console"];

const DEFAULT_HORIZONTAL_LAYOUT: PanelLayoutState = {
  editor: 43,
  preview: 39,
  sidebar: 18,
};
const DEFAULT_VERTICAL_LAYOUT: PanelLayoutState = {
  editor: 40,
  preview: 40,
  sidebar: 20,
};
const DEFAULT_WORKBENCH_LAYOUT: PanelLayoutState = {
  console: 10,
  content: 90,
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
    return isPanelLayout(parsedValue, panelIds) ? parsedValue : fallback;
  } catch {
    return fallback;
  }
}

function usePersistedPanelLayout(
  storageKey: string,
  panelIds: readonly string[],
  fallback: PanelLayoutState
) {
  const [layout, setLayout] = useState<PanelLayoutState>(fallback);
  const [layoutKey, setLayoutKey] = useState(`${storageKey}:ssr`);

  const hydrateLayout = useEffectEvent(() => {
    setLayout(readPersistedPanelLayout(storageKey, panelIds, fallback));
    setLayoutKey(`${storageKey}:hydrated`);
  });

  useEffect(() => {
    queueMicrotask(() => {
      hydrateLayout();
    });
  }, [fallback, storageKey]);

  function onLayoutChanged(nextLayout: Layout, meta: LayoutChangedMeta) {
    if (!meta.isUserInteraction || !isPanelLayout(nextLayout, panelIds)) {
      return;
    }

    setLayout(nextLayout);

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
              resizeTargetMinimumSize={{ coarse: 16, fine: 10 }}
              className="h-full gap-2"
            >
              <Panel
                id="content"
                defaultSize={90}
                minSize={25}
              >
                <Group
                  key={panelLayout.layoutKey}
                  id={isCompactLayout ? "texforge-shell-vertical" : "texforge-shell-horizontal"}
                  orientation={isCompactLayout ? "vertical" : "horizontal"}
                  defaultLayout={panelLayout.defaultLayout}
                  onLayoutChanged={panelLayout.onLayoutChanged}
                  resizeTargetMinimumSize={{ coarse: 36, fine: 18 }}
                  className="h-full gap-2"
                >
                  <Panel
                    id="sidebar"
                    defaultSize={isCompactLayout ? 20 : 18}
                    minSize={isCompactLayout ? 18 : 16}
                  >
                    <Sidebar />
                  </Panel>

                  <Separator
                    className={`tf-resize-handle shrink-0 rounded-full ${
                      isCompactLayout
                        ? "tf-resize-handle-vertical h-2"
                        : "tf-resize-handle-horizontal hidden w-2 md:block"
                    }`}
                  />

                  <Panel
                    id="editor"
                    defaultSize={isCompactLayout ? 40 : 43}
                    minSize={isCompactLayout ? 28 : 31}
                  >
                    <Editor />
                  </Panel>

                  <Separator
                    className={`tf-resize-handle shrink-0 rounded-full ${
                      isCompactLayout
                        ? "tf-resize-handle-vertical h-2"
                        : "tf-resize-handle-horizontal hidden w-2 md:block"
                    }`}
                  />

                  <Panel
                    id="preview"
                    defaultSize={isCompactLayout ? 40 : 39}
                    minSize={isCompactLayout ? 26 : 30}
                  >
                    <PdfViewer />
                  </Panel>
                </Group>
              </Panel>

              <Separator
                className="tf-resize-handle tf-resize-handle-vertical h-2 shrink-0 rounded-full"
              />

              <Panel
                id="console"
                defaultSize={10}
                minSize={7}
                maxSize={75}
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
