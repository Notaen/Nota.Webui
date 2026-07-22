import { useState, useRef, useEffect, useCallback } from "react";
import { ArrowUp, ShieldCheck, ShieldX, Settings, UserCircle2, FileText, Trash2 } from "lucide-react";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
}

interface PermissionPrompt {
  permissionId: string;
  prompt: string;
  requestId: string;
}

interface PersonaInfo {
  name: string;
  files: string[];
}

interface Settings {
  api_url: string;
  api_key: string;
  model: string;
}

const API_BASE = ""; // same origin

function App() {
  const [personas, setPersonas] = useState<string[]>([]);
  const [selectedPersona, setSelectedPersona] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [permission, setPermission] = useState<PermissionPrompt | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [draftSettings, setDraftSettings] = useState<Settings | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (!el) return;
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, waiting, permission, scrollToBottom]);

  const resizeTextarea = useCallback(() => {
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
    });
  }, []);

  const loadPersonas = useCallback(async () => {
    try {
      const r = await fetch(`${API_BASE}/api/personas`);
      if (!r.ok) return;
      const list: string[] = await r.json();
      setPersonas(list);
      if (list.length > 0 && !selectedPersona) {
        setSelectedPersona(list[0]);
      }
    } catch (e) {
      console.error("loadPersonas failed:", e);
    }
  }, [selectedPersona]);

  useEffect(() => {
    loadPersonas();
  }, [loadPersonas]);

  const connectWs = useCallback(() => {
    if (wsRef.current) wsRef.current.close();
    const proto = window.location.protocol === "https:" ? "wss" : "ws";
    const url = `${proto}://${window.location.host}/ws/chat`;
    const ws = new WebSocket(url);
    wsRef.current = ws;
    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data.type === "message") {
          setMessages((prev) => [
            ...prev,
            { id: crypto.randomUUID(), role: "assistant", content: data.content },
          ]);
          setWaiting(false);
        } else if (data.type === "permission_needed") {
          setPermission({
            permissionId: data.permission_id,
            prompt: data.prompt,
            requestId: data.request_id,
          });
        } else if (data.type === "error") {
          setMessages((prev) => [
            ...prev,
            { id: crypto.randomUUID(), role: "assistant", content: `Error: ${data.content}` },
          ]);
          setWaiting(false);
        }
      } catch (e) {
        console.error("ws message parse failed:", e);
      }
    };
    ws.onclose = () => {
      wsRef.current = null;
    };
  }, []);

  useEffect(() => {
    connectWs();
    return () => {
      wsRef.current?.close();
    };
  }, [connectWs]);

  const send = () => {
    const text = input.trim();
    if (!text || !selectedPersona || waiting) return;
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;

    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "user", content: text },
    ]);
    setInput("");
    setWaiting(true);
    const requestId = crypto.randomUUID();
    wsRef.current.send(
      JSON.stringify({
        type: "send",
        persona: selectedPersona,
        content: text,
        request_id: requestId,
      })
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  const onPermission = (approved: boolean) => {
    if (!permission) return;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: "permission",
          permission_id: permission.permissionId,
          approved,
        })
      );
    }
    setPermission(null);
  };

  const onCreatePersona = async () => {
    const name = window.prompt("Persona name:");
    if (!name) return;
    await fetch(`${API_BASE}/api/personas`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    await loadPersonas();
    setSelectedPersona(name);
  };

  const onDeletePersona = async (name: string) => {
    if (!window.confirm(`Delete persona "${name}"?`)) return;
    await fetch(`${API_BASE}/api/personas/${encodeURIComponent(name)}`, {
      method: "DELETE",
    });
    if (selectedPersona === name) {
      setSelectedPersona(null);
      setMessages([]);
    }
    await loadPersonas();
  };

  const openSettings = async () => {
    const r = await fetch(`${API_BASE}/api/settings`);
    const cfg: Settings = await r.json();
    setSettings(cfg);
    setDraftSettings(cfg);
    setShowSettings(true);
  };

  const saveSettings = async () => {
    if (!draftSettings) return;
    await fetch(`${API_BASE}/api/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draftSettings),
    });
    setSettings(draftSettings);
    setShowSettings(false);
  };

  const openPersonaFiles = async (name: string) => {
    const r = await fetch(`${API_BASE}/api/personas/${encodeURIComponent(name)}`);
    if (!r.ok) return;
    const info: PersonaInfo = await r.json();
    const file = window.prompt(
      `Files for ${name}: ${info.files.join(", ")}\n\nEnter filename to read (solo.md / memory.md):`,
      "solo.md"
    );
    if (!file) return;
    const fr = await fetch(
      `${API_BASE}/api/personas/${encodeURIComponent(name)}/files/${encodeURIComponent(file)}`
    );
    if (!fr.ok) {
      alert("Failed to read file");
      return;
    }
    const data = await fr.json();
    alert(data.content);
  };

  const hasMessages = messages.length > 0;

  return (
    <div className="flex h-full overflow-hidden bg-background text-foreground">
      <aside className="flex w-60 shrink-0 flex-col border-r border-border bg-secondary/30">
        <div className="px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded bg-purple-600 flex items-center justify-center text-white text-xs font-bold">
              N
            </div>
            <span className="font-semibold text-sm">nota</span>
          </div>
        </div>

        <div className="flex items-center justify-between px-3 py-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Personas
          </span>
          <button
            type="button"
            onClick={onCreatePersona}
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Add persona"
          >
            +
          </button>
        </div>

        <ul className="flex-1 overflow-y-auto px-2">
          {personas.map((name) => (
            <li
              key={name}
              className={`group flex items-center justify-between rounded-md px-2 py-1.5 text-sm cursor-pointer ${
                selectedPersona === name
                  ? "bg-secondary text-foreground"
                  : "text-foreground/80 hover:bg-muted"
              }`}
              onClick={() => {
                setSelectedPersona(name);
                setMessages([]);
                setPermission(null);
              }}
            >
              <span className="flex items-center gap-2 min-w-0">
                <UserCircle2 className="h-4 w-4 shrink-0" />
                <span className="truncate">{name}</span>
              </span>
              <span className="flex gap-1 opacity-0 group-hover:opacity-100">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openPersonaFiles(name);
                  }}
                  className="rounded p-1 text-muted-foreground hover:text-foreground"
                  aria-label="Files"
                >
                  <FileText className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeletePersona(name);
                  }}
                  className="rounded p-1 text-muted-foreground hover:text-destructive"
                  aria-label="Delete"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </span>
            </li>
          ))}
          {personas.length === 0 && (
            <li className="px-2 py-2 text-xs text-muted-foreground">
              No personas. Click + to create.
            </li>
          )}
        </ul>

        <div className="border-t border-border p-2">
          <button
            type="button"
            onClick={openSettings}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-foreground/80 hover:bg-muted"
          >
            <Settings className="h-4 w-4" />
            <span>Settings</span>
          </button>
        </div>
      </aside>

      <div className="relative flex flex-1 flex-col overflow-hidden">
        <div
          ref={scrollRef}
          className="absolute inset-0 overflow-y-auto overflow-x-hidden"
        >
          {hasMessages ? (
            <div className="mx-auto flex min-h-full w-full max-w-[64rem] flex-col">
              <div className="flex flex-1 flex-col px-3 pb-4 pt-4 sm:px-4">
                <div className="mx-auto w-full max-w-[49.5rem] space-y-5">
                  {messages.map((m) =>
                    m.role === "user" ? (
                      <div
                        key={m.id}
                        className="ml-auto flex max-w-[min(85%,36rem)] flex-col items-end gap-1.5"
                      >
                        <p className="ml-auto w-fit max-w-full min-w-0 rounded-[18px] bg-secondary/70 px-4 py-2 text-left text-[16px] leading-[1.75] whitespace-pre-wrap [overflow-wrap:anywhere]">
                          {m.content}
                        </p>
                      </div>
                    ) : (
                      <div
                        key={m.id}
                        className="w-full text-[15px] leading-[1.625]"
                      >
                        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                          {m.content}
                        </p>
                      </div>
                    )
                  )}
                  {waiting && !permission && (
                    <div className="w-full">
                      <span className="inline-flex items-center gap-1 py-1">
                        <Dot delay="0ms" />
                        <Dot delay="150ms" />
                        <Dot delay="300ms" />
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="sticky bottom-0 z-10 bg-background">
                <div className="mx-auto w-full max-w-[49.5rem] px-3 pb-3 sm:px-4">
                  {permission && (
                    <PermissionDialog prompt={permission} onDecision={onPermission} />
                  )}
                  <Composer
                    value={input}
                    onChange={(v) => {
                      setInput(v);
                      resizeTextarea();
                    }}
                    onKeyDown={handleKeyDown}
                    onSend={send}
                    textareaRef={textareaRef}
                    disabled={waiting || !selectedPersona}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="mx-auto flex min-h-full w-full max-w-[72rem] flex-col px-3 sm:px-4">
              <div className="flex w-full flex-1 flex-col items-center justify-center pb-3 pt-6 sm:py-12">
                <div className="w-full max-w-[49.5rem]">
                  {selectedPersona ? (
                    <Composer
                      value={input}
                      onChange={(v) => {
                        setInput(v);
                        resizeTextarea();
                      }}
                      onKeyDown={handleKeyDown}
                      onSend={send}
                      textareaRef={textareaRef}
                      disabled={waiting}
                    />
                  ) : (
                    <p className="text-center text-sm text-muted-foreground">
                      Select or create a persona in the sidebar to start chatting.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="pointer-events-none absolute inset-x-0 top-0 h-6 bg-gradient-to-b from-background to-transparent" />
      </div>

      {showSettings && draftSettings && (
        <SettingsDialog
          draft={draftSettings}
          onChange={setDraftSettings}
          onClose={() => setShowSettings(false)}
          onSave={saveSettings}
        />
      )}
    </div>
  );
}

function PermissionDialog({
  prompt,
  onDecision,
}: {
  prompt: PermissionPrompt;
  onDecision: (approved: boolean) => void;
}) {
  return (
    <div className="mb-3 rounded-2xl border border-amber-500/30 bg-amber-50 p-4 dark:border-amber-400/30 dark:bg-amber-950/40">
      <div className="mb-2 flex items-center gap-2 text-amber-700 dark:text-amber-300">
        <ShieldCheck className="h-4 w-4" />
        <span className="text-sm font-medium">Permission requested</span>
      </div>
      <p className="mb-3 text-sm text-foreground/80 whitespace-pre-wrap">
        {prompt.prompt}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onDecision(true)}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          Allow
        </button>
        <button
          type="button"
          onClick={() => onDecision(false)}
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:bg-secondary"
        >
          <ShieldX className="h-3.5 w-3.5" />
          Deny
        </button>
      </div>
    </div>
  );
}

function SettingsDialog({
  draft,
  onChange,
  onClose,
  onSave,
}: {
  draft: Settings;
  onChange: (s: Settings) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-lg">
        <h2 className="mb-3 text-base font-semibold">Settings</h2>
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">
              API URL
            </label>
            <input
              type="text"
              value={draft.api_url}
              onChange={(e) => onChange({ ...draft, api_url: e.target.value })}
              className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm outline-none focus:ring-1 focus:ring-ring"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">
              API Key
            </label>
            <input
              type="password"
              value={draft.api_key}
              onChange={(e) => onChange({ ...draft, api_key: e.target.value })}
              className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm outline-none focus:ring-1 focus:ring-ring"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">
              Model
            </label>
            <input
              type="text"
              value={draft.model}
              onChange={(e) => onChange({ ...draft, model: e.target.value })}
              className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm outline-none focus:ring-1 focus:ring-ring"
            />
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:bg-secondary"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSave}
            className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

function Composer({
  value,
  onChange,
  onKeyDown,
  onSend,
  textareaRef,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  onSend: () => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  disabled: boolean;
}) {
  const canSend = value.trim().length > 0 && !disabled;

  return (
    <div className="flex items-end gap-2 rounded-2xl border border-border bg-card px-3 py-2 shadow-sm focus-within:ring-1 focus-within:ring-ring/40">
      <textarea
        ref={textareaRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={disabled ? "Waiting for response..." : "Message..."}
        rows={1}
        disabled={disabled}
        className="flex-1 resize-none bg-transparent text-[15px] leading-relaxed outline-none placeholder:text-muted-foreground/60 disabled:opacity-50"
        style={{ maxHeight: "260px" }}
      />
      <button
        type="button"
        onClick={onSend}
        disabled={!canSend}
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-opacity disabled:opacity-30"
        aria-label="Send"
      >
        <ArrowUp className="h-4 w-4" />
      </button>
    </div>
  );
}

function Dot({ delay }: { delay: string }) {
  return (
    <span
      style={{ animationDelay: delay }}
      className="inline-block h-1.5 w-1.5 rounded-full bg-muted-foreground/60 animate-bounce"
    />
  );
}

export default App;
