"use client";

import {
  Check,
  ChevronDown,
  Cpu,
  Download,
  Monitor,
  Moon,
  RotateCcw,
  Sun,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useModels } from "@/hooks/use-models";
import { useSettings } from "@/hooks/use-settings";
import { DEFAULT_SETTINGS } from "@/config/defaults";
import { applyAppearanceSettings } from "@/lib/appearance";
import { cn } from "@/lib/utils";
import {
  SETTINGS_SCHEMAS,
  type PatchSettingsInput,
  type SettingKey,
  type SettingsMap,
} from "@/lib/validation/settings";
import type { SerializedModel } from "@/types/ollama";
import { TtsVoiceSelector } from "./tts-voice-selector";

const NUM_CTX_PRESETS = [2048, 4096, 8192, 16384, 32768] as const;

const KEEP_ALIVE_OPTIONS = [
  { value: "5m", label: "5 minutes (Default)" },
  { value: "15m", label: "15 minutes" },
  { value: "1h", label: "1 hour" },
  { value: "0", label: "Unload immediately (0)" },
  { value: "-1", label: "Keep loaded (-1)" },
] as const;

const THEME_OPTIONS = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
] as const;

const FONT_SIZE_OPTIONS = [
  { value: "sm", label: "Small" },
  { value: "md", label: "Default" },
  { value: "lg", label: "Large" },
] as const;

const COLOR_PALETTE_OPTIONS = [
  {
    value: "neutral",
    label: "Neutral",
    colors: ["#f5f5f5", "#262626", "#737373"],
  },
  {
    value: "slate",
    label: "Slate",
    colors: ["#f1f5f9", "#1e293b", "#64748b"],
  },
  {
    value: "warm",
    label: "Warm",
    colors: ["#faf7f2", "#3f342b", "#b77945"],
  },
] as const satisfies readonly {
  value: SettingsMap["colorPalette"];
  label: string;
  colors: readonly string[];
}[];

const UI_FONT_OPTIONS = [
  { value: "system", label: "System" },
  { value: "inter", label: "Inter" },
  { value: "roboto", label: "Roboto" },
  { value: "noto-sans", label: "Noto Sans" },
] as const satisfies readonly {
  value: SettingsMap["uiFont"];
  label: string;
}[];

const CODE_FONT_OPTIONS = [
  { value: "system", label: "System" },
  { value: "jetbrains-mono", label: "JetBrains Mono" },
  { value: "fira-code", label: "Fira Code" },
] as const satisfies readonly {
  value: SettingsMap["codeFont"];
  label: string;
}[];

interface SettingsFormProps {
  initialSettings: SettingsMap;
  initialModels: SerializedModel[];
  section?: SettingsSectionId;
  embedded?: boolean;
}

export type SettingsSectionId =
  | "general"
  | "models"
  | "appearance"
  | "voices"
  | "advanced";

export function SettingsForm({
  initialSettings,
  initialModels,
  section,
  embedded = false,
}: SettingsFormProps) {
  const router = useRouter();
  const { setTheme } = useTheme();
  const { settings, updateSettings } = useSettings(initialSettings);
  const { models } = useModels(
    initialModels,
    section === undefined || section === "models"
  );

  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">(
    "idle"
  );
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Local drafts for smooth slider dragging & numeric typing before commit.
  const [tempDraft, setTempDraft] = useState<string>(
    String(settings.defaultTemperature)
  );
  const [topPDraft, setTopPDraft] = useState<string>(
    String(settings.defaultTopP)
  );
  const [numCtxDraft, setNumCtxDraft] = useState<string>(
    String(settings.defaultNumCtx)
  );
  const [repeatPenaltyDraft, setRepeatPenaltyDraft] = useState<string>(
    String(settings.defaultRepeatPenalty)
  );
  const [numPredictDraft, setNumPredictDraft] = useState<string>(
    settings.defaultNumPredict === null ? "" : String(settings.defaultNumPredict)
  );
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<SettingKey, string>>
  >({});

  useEffect(() => {
    applyAppearanceSettings(settings);
  }, [settings]);

  // Keep drafts synchronized when external updates arrive (e.g. topbar theme/sidebar).
  useEffect(() => {
    setTempDraft(String(settings.defaultTemperature));
  }, [settings.defaultTemperature]);

  useEffect(() => {
    setTopPDraft(String(settings.defaultTopP));
  }, [settings.defaultTopP]);

  useEffect(() => {
    setNumCtxDraft(String(settings.defaultNumCtx));
  }, [settings.defaultNumCtx]);

  useEffect(() => {
    setRepeatPenaltyDraft(String(settings.defaultRepeatPenalty));
  }, [settings.defaultRepeatPenalty]);

  useEffect(() => {
    setNumPredictDraft(
      settings.defaultNumPredict === null
        ? ""
        : String(settings.defaultNumPredict)
    );
  }, [settings.defaultNumPredict]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    };
  }, []);

  function markSaved() {
    setSaveState("saved");
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    savedTimerRef.current = setTimeout(() => {
      setSaveState("idle");
    }, 2000);
  }

  function clearFieldError(key: SettingKey) {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  async function commitField<K extends SettingKey>(
    key: K,
    value: SettingsMap[K]
  ): Promise<boolean> {
    const parsed = SETTINGS_SCHEMAS[key].safeParse(value);
    if (!parsed.success) {
      const msg = parsed.error.issues[0]?.message ?? "Invalid value";
      setFieldErrors((prev) => ({ ...prev, [key]: msg }));
      return false;
    }

    clearFieldError(key);
    setSaveState("saving");

    const res = await updateSettings({ [key]: parsed.data });
    if (!res.ok) {
      setSaveState("idle");
      setFieldErrors((prev) => ({ ...prev, [key]: res.error }));
      toast.error(res.error);
      return false;
    }

    markSaved();
    if (key === "defaultModel") {
      router.refresh();
    }
    return true;
  }

  async function handleThemeChange(next: SettingsMap["theme"]) {
    const prev = settings.theme;
    setTheme(next);
    const ok = await commitField("theme", next);
    if (!ok) {
      setTheme(prev);
    }
  }

  async function handleFontSizeChange(next: SettingsMap["fontSize"]) {
    const prev = settings.fontSize;
    document.documentElement.dataset.fontSize = next;
    const ok = await commitField("fontSize", next);
    if (!ok) {
      document.documentElement.dataset.fontSize = prev;
    }
  }

  const isAtDefaults =
    settings.defaultModel === DEFAULT_SETTINGS.defaultModel &&
    settings.defaultTemperature === DEFAULT_SETTINGS.defaultTemperature &&
    settings.defaultTopP === DEFAULT_SETTINGS.defaultTopP &&
    settings.defaultNumCtx === DEFAULT_SETTINGS.defaultNumCtx &&
    settings.defaultRepeatPenalty === DEFAULT_SETTINGS.defaultRepeatPenalty &&
    settings.defaultNumPredict === DEFAULT_SETTINGS.defaultNumPredict &&
    String(settings.defaultKeepAlive) ===
      String(DEFAULT_SETTINGS.defaultKeepAlive) &&
    settings.theme === DEFAULT_SETTINGS.theme &&
    settings.fontSize === DEFAULT_SETTINGS.fontSize &&
    settings.colorPalette === DEFAULT_SETTINGS.colorPalette &&
    settings.uiFont === DEFAULT_SETTINGS.uiFont &&
    settings.codeFont === DEFAULT_SETTINGS.codeFont &&
    settings.sidebarCollapsed === DEFAULT_SETTINGS.sidebarCollapsed &&
    settings.sidebarWidth === DEFAULT_SETTINGS.sidebarWidth;

  async function handleReset() {
    if (isAtDefaults) return;
    const prevTheme = settings.theme;
    const prevFontSize = settings.fontSize;
    const resetPatch: PatchSettingsInput = {
      defaultModel: DEFAULT_SETTINGS.defaultModel,
      defaultTemperature: DEFAULT_SETTINGS.defaultTemperature,
      defaultTopP: DEFAULT_SETTINGS.defaultTopP,
      defaultNumCtx: DEFAULT_SETTINGS.defaultNumCtx,
      defaultRepeatPenalty: DEFAULT_SETTINGS.defaultRepeatPenalty,
      defaultNumPredict: DEFAULT_SETTINGS.defaultNumPredict,
      defaultKeepAlive: DEFAULT_SETTINGS.defaultKeepAlive,
      theme: DEFAULT_SETTINGS.theme,
      fontSize: DEFAULT_SETTINGS.fontSize,
      colorPalette: DEFAULT_SETTINGS.colorPalette,
      uiFont: DEFAULT_SETTINGS.uiFont,
      codeFont: DEFAULT_SETTINGS.codeFont,
      sidebarCollapsed: DEFAULT_SETTINGS.sidebarCollapsed,
      sidebarWidth: DEFAULT_SETTINGS.sidebarWidth,
    };

    setFieldErrors({});
    setSaveState("saving");
    setTheme(DEFAULT_SETTINGS.theme);
    document.documentElement.dataset.fontSize = DEFAULT_SETTINGS.fontSize;

    const res = await updateSettings(resetPatch);
    if (!res.ok) {
      setSaveState("idle");
      setTheme(prevTheme);
      document.documentElement.dataset.fontSize = prevFontSize;
      toast.error(res.error);
      return;
    }

    markSaved();
    router.refresh();
    toast.success("Settings reset to defaults.");
  }

  function commitNumericDraft(
    key:
      | "defaultTemperature"
      | "defaultTopP"
      | "defaultNumCtx"
      | "defaultRepeatPenalty",
    raw: string,
    revertValue: number,
    setDraft: (v: string) => void,
    integer = false
  ) {
    const trimmed = raw.trim();
    const num = Number(trimmed);
    if (trimmed === "" || !Number.isFinite(num) || (integer && !Number.isInteger(num))) {
      const message = integer ? "Must be a valid integer" : "Must be a valid number";
      setFieldErrors((prev) => ({ ...prev, [key]: message }));
      setDraft(String(revertValue));
      return;
    }

    void commitField(key, num).then((ok) => {
      if (!ok) {
        setDraft(String(revertValue));
      }
    });
  }

  function commitNumPredictDraft(raw: string) {
    const trimmed = raw.trim();
    if (trimmed === "") {
      void commitField("defaultNumPredict", null);
      return;
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num) || !Number.isInteger(num)) {
      setFieldErrors((prev) => ({
        ...prev,
        defaultNumPredict: "Must be a positive integer",
      }));
      setNumPredictDraft(
        settings.defaultNumPredict === null
          ? ""
          : String(settings.defaultNumPredict)
      );
      return;
    }
    void commitField("defaultNumPredict", num).then((ok) => {
      if (!ok) {
        setNumPredictDraft(
          settings.defaultNumPredict === null
            ? ""
            : String(settings.defaultNumPredict)
        );
      }
    });
  }

  const parsedTemp = Number(tempDraft);
  const sliderTemp = Number.isFinite(parsedTemp)
    ? Math.min(2, Math.max(0, parsedTemp))
    : settings.defaultTemperature;

  const parsedTopP = Number(topPDraft);
  const sliderTopP = Number.isFinite(parsedTopP)
    ? Math.min(1, Math.max(0, parsedTopP))
    : settings.defaultTopP;

  const parsedRepeat = Number(repeatPenaltyDraft);
  const sliderRepeat = Number.isFinite(parsedRepeat)
    ? Math.min(2, Math.max(0.5, parsedRepeat))
    : settings.defaultRepeatPenalty;

  const currentKeepAliveLabel =
    KEEP_ALIVE_OPTIONS.find(
      (opt) => opt.value === String(settings.defaultKeepAlive)
    )?.label ?? String(settings.defaultKeepAlive);
  const showSection = (target: SettingsSectionId) =>
    section === undefined || section === target;
  const saveIndicator =
    saveState === "saving" ? (
      <span>Saving…</span>
    ) : saveState === "saved" ? (
      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
        <Check className="size-3.5" />
        Saved
      </span>
    ) : null;

  return (
    <div
      className={cn(
        "flex flex-col",
        embedded ? "min-h-0" : "h-full overflow-hidden"
      )}
    >
      {embedded ? (
        <div
          className="flex h-8 shrink-0 items-center justify-end px-5 text-xs text-muted-foreground"
          aria-live="polite"
        >
          {saveIndicator}
        </div>
      ) : (
        <div className="flex shrink-0 items-center justify-between border-b border-border px-6 py-4">
          <div>
            <h1 className="text-lg font-semibold">Settings</h1>
            <p className="text-xs text-muted-foreground">
              Default model parameters and workspace preferences
            </p>
          </div>

          <div className="h-5 text-xs text-muted-foreground" aria-live="polite">
            {saveIndicator}
          </div>
        </div>
      )}

      <div
        className={cn(
          "px-6 py-6",
          !embedded && "flex-1 overflow-y-auto",
          embedded && "px-5 py-2"
        )}
      >
        <div className="mx-auto max-w-2xl space-y-8 pb-10">
          <div hidden={!showSection("models")}>
          <section className="space-y-4">
            <div>
              <h2 className="text-sm font-semibold">New conversations</h2>
              <p className="text-xs text-muted-foreground">
                Choose which model new conversations start with.
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <Label htmlFor="default-model-trigger" className="text-sm">
                Default model
              </Label>

              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      id="default-model-trigger"
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full justify-between gap-2 text-xs font-normal sm:w-64"
                    />
                  }
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Cpu className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate">
                      {settings.defaultModel ?? "No default"}
                    </span>
                  </span>
                  <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                </DropdownMenuTrigger>

                <DropdownMenuContent align="end" className="w-64">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>Installed Models</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => void commitField("defaultModel", null)}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span>No default</span>
                      {settings.defaultModel === null && (
                        <Check className="size-3.5 shrink-0" />
                      )}
                    </DropdownMenuItem>
                    {models.map((model) => {
                      const isSelected = model.name === settings.defaultModel;
                      return (
                        <DropdownMenuItem
                          key={model.name}
                          onClick={() =>
                            void commitField("defaultModel", model.name)
                          }
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="truncate">{model.name}</span>
                          {isSelected && <Check className="size-3.5 shrink-0" />}
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </section>

          {!embedded ? <Separator /> : null}
          </div>

          <div hidden={!showSection("general")}>
          <section className="space-y-5">
            <div>
              <h2 className="text-sm font-semibold">Chat Defaults</h2>
              <p className="text-xs text-muted-foreground">
                Applied to Ollama on every chat request unless overridden.
              </p>
            </div>

            {/* Temperature */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label htmlFor="default-temperature" className="text-sm">
                    Temperature
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Lower is more deterministic; higher is more creative (0–2).
                  </p>
                </div>
                <Input
                  id="default-temperature"
                  type="number"
                  step="0.1"
                  min={0}
                  max={2}
                  value={tempDraft}
                  onChange={(e) => {
                    clearFieldError("defaultTemperature");
                    setTempDraft(e.target.value);
                  }}
                  onBlur={() =>
                    commitNumericDraft(
                      "defaultTemperature",
                      tempDraft,
                      settings.defaultTemperature,
                      setTempDraft
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.currentTarget.blur();
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.defaultTemperature)}
                  aria-describedby={
                    fieldErrors.defaultTemperature
                      ? "default-temperature-error"
                      : undefined
                  }
                  className="w-20 text-right font-mono text-xs"
                />
              </div>
              <Slider
                aria-label="Temperature slider"
                min={0}
                max={2}
                step={0.1}
                value={[sliderTemp]}
                onValueChange={(val) => {
                  const next = Array.isArray(val) ? val[0] : val;
                  clearFieldError("defaultTemperature");
                  setTempDraft(String(next));
                }}
                onValueCommitted={(val) => {
                  const next = Array.isArray(val) ? val[0] : val;
                  void commitField("defaultTemperature", next);
                }}
              />
              {fieldErrors.defaultTemperature ? (
                <p
                  id="default-temperature-error"
                  className="text-xs text-destructive"
                  role="alert"
                >
                  {fieldErrors.defaultTemperature}
                </p>
              ) : null}
            </div>

            {/* Top P */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label htmlFor="default-top-p" className="text-sm">
                    Top P
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Nucleus sampling probability threshold (0–1).
                  </p>
                </div>
                <Input
                  id="default-top-p"
                  type="number"
                  step="0.05"
                  min={0}
                  max={1}
                  value={topPDraft}
                  onChange={(e) => {
                    clearFieldError("defaultTopP");
                    setTopPDraft(e.target.value);
                  }}
                  onBlur={() =>
                    commitNumericDraft(
                      "defaultTopP",
                      topPDraft,
                      settings.defaultTopP,
                      setTopPDraft
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.currentTarget.blur();
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.defaultTopP)}
                  aria-describedby={
                    fieldErrors.defaultTopP ? "default-top-p-error" : undefined
                  }
                  className="w-20 text-right font-mono text-xs"
                />
              </div>
              <Slider
                aria-label="Top P slider"
                min={0}
                max={1}
                step={0.05}
                value={[sliderTopP]}
                onValueChange={(val) => {
                  const next = Array.isArray(val) ? val[0] : val;
                  clearFieldError("defaultTopP");
                  setTopPDraft(String(next));
                }}
                onValueCommitted={(val) => {
                  const next = Array.isArray(val) ? val[0] : val;
                  void commitField("defaultTopP", next);
                }}
              />
              {fieldErrors.defaultTopP ? (
                <p
                  id="default-top-p-error"
                  className="text-xs text-destructive"
                  role="alert"
                >
                  {fieldErrors.defaultTopP}
                </p>
              ) : null}
            </div>

            {/* Context Window (num_ctx) */}
            <div className="space-y-2">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <Label htmlFor="default-num-ctx" className="text-sm">
                    Context window (num_ctx)
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Tokens kept in memory per request (512–131072).
                  </p>
                </div>
                <Input
                  id="default-num-ctx"
                  type="number"
                  step={512}
                  min={512}
                  max={131072}
                  value={numCtxDraft}
                  onChange={(e) => {
                    clearFieldError("defaultNumCtx");
                    setNumCtxDraft(e.target.value);
                  }}
                  onBlur={() =>
                    commitNumericDraft(
                      "defaultNumCtx",
                      numCtxDraft,
                      settings.defaultNumCtx,
                      setNumCtxDraft,
                      true
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.currentTarget.blur();
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.defaultNumCtx)}
                  className="w-28 text-right font-mono text-xs"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {NUM_CTX_PRESETS.map((preset) => {
                  const active = settings.defaultNumCtx === preset;
                  return (
                    <Button
                      key={preset}
                      type="button"
                      variant={active ? "secondary" : "outline"}
                      size="xs"
                      onClick={() => {
                        setNumCtxDraft(String(preset));
                        void commitField("defaultNumCtx", preset);
                      }}
                      className="font-mono text-xs"
                    >
                      {preset / 1024}k
                    </Button>
                  );
                })}
              </div>

              {fieldErrors.defaultNumCtx ? (
                <p className="text-xs text-destructive" role="alert">
                  {fieldErrors.defaultNumCtx}
                </p>
              ) : null}
            </div>

            {/* Suggested follow-ups */}
            <div className="flex items-center justify-between gap-4 pt-1">
              <div>
                <Label htmlFor="show-suggestions" className="text-sm">
                  Suggested follow-ups
                </Label>
                <p className="text-xs text-muted-foreground">
                  Show clickable follow-up question chips after assistant replies.
                </p>
              </div>
              <Switch
                id="show-suggestions"
                checked={settings.showSuggestions}
                onCheckedChange={(checked) => {
                  void commitField("showSuggestions", checked);
                }}
              />
            </div>
          </section>

          {!embedded ? <Separator /> : null}
          </div>

          <div hidden={!showSection("voices")}>
          <section className="space-y-5">
            <div>
              <h2 className="text-sm font-semibold">Voices</h2>
              <p className="text-xs text-muted-foreground">
                Configure local Piper text-to-speech voices and audition samples.
              </p>
            </div>
            <TtsVoiceSelector
              value={settings.ttsVoice}
              onChange={(voiceId) => {
                void commitField("ttsVoice", voiceId);
              }}
            />
          </section>

          {!embedded ? <Separator /> : null}
          </div>

          <div hidden={!showSection("advanced")}>
          <section className="space-y-5">
            <div>
              <h2 className="text-sm font-semibold">Advanced</h2>
              <p className="text-xs text-muted-foreground">
                Repetition guards, token caps, and model memory retention.
              </p>
            </div>

            {/* Repeat Penalty */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label htmlFor="default-repeat-penalty" className="text-sm">
                    Repeat penalty
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Penalizes repeated phrases (0.5–2.0; 1.1 reduces loops on
                    small models).
                  </p>
                </div>
                <Input
                  id="default-repeat-penalty"
                  type="number"
                  step="0.05"
                  min={0.5}
                  max={2}
                  value={repeatPenaltyDraft}
                  onChange={(e) => {
                    clearFieldError("defaultRepeatPenalty");
                    setRepeatPenaltyDraft(e.target.value);
                  }}
                  onBlur={() =>
                    commitNumericDraft(
                      "defaultRepeatPenalty",
                      repeatPenaltyDraft,
                      settings.defaultRepeatPenalty,
                      setRepeatPenaltyDraft
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.currentTarget.blur();
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.defaultRepeatPenalty)}
                  className="w-20 text-right font-mono text-xs"
                />
              </div>
              <Slider
                aria-label="Repeat penalty slider"
                min={0.5}
                max={2}
                step={0.05}
                value={[sliderRepeat]}
                onValueChange={(val) => {
                  const next = Array.isArray(val) ? val[0] : val;
                  clearFieldError("defaultRepeatPenalty");
                  setRepeatPenaltyDraft(String(next));
                }}
                onValueCommitted={(val) => {
                  const next = Array.isArray(val) ? val[0] : val;
                  void commitField("defaultRepeatPenalty", next);
                }}
              />
              {fieldErrors.defaultRepeatPenalty ? (
                <p className="text-xs text-destructive" role="alert">
                  {fieldErrors.defaultRepeatPenalty}
                </p>
              ) : null}
            </div>

            {/* Max tokens (num_predict) */}
            <div className="space-y-2">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <Label htmlFor="default-num-predict" className="text-sm">
                    Max response tokens (num_predict)
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Cap tokens per reply, or leave unlimited.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant={
                      settings.defaultNumPredict === null
                        ? "secondary"
                        : "outline"
                    }
                    size="xs"
                    onClick={() => {
                      setNumPredictDraft("");
                      void commitField("defaultNumPredict", null);
                    }}
                  >
                    Unlimited
                  </Button>
                  <Input
                    id="default-num-predict"
                    type="number"
                    min={1}
                    max={131072}
                    placeholder="Unlimited"
                    value={numPredictDraft}
                    onChange={(e) => {
                      clearFieldError("defaultNumPredict");
                      setNumPredictDraft(e.target.value);
                    }}
                    onBlur={() => commitNumPredictDraft(numPredictDraft)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.currentTarget.blur();
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.defaultNumPredict)}
                    className="w-28 text-right font-mono text-xs"
                  />
                </div>
              </div>
              {fieldErrors.defaultNumPredict ? (
                <p className="text-xs text-destructive" role="alert">
                  {fieldErrors.defaultNumPredict}
                </p>
              ) : null}
            </div>

            {/* Keep Alive */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <Label htmlFor="keep-alive-trigger" className="text-sm">
                  Keep model loaded (keep_alive)
                </Label>
                <p className="text-xs text-muted-foreground">
                  How long Ollama keeps the model in RAM/VRAM after a reply.
                </p>
              </div>

              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      id="keep-alive-trigger"
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full justify-between gap-2 text-xs font-normal sm:w-56"
                    />
                  }
                >
                  <span className="truncate">{currentKeepAliveLabel}</span>
                  <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                </DropdownMenuTrigger>

                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>Memory Retention</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {KEEP_ALIVE_OPTIONS.map((opt) => {
                      const active =
                        String(settings.defaultKeepAlive) === opt.value;
                      return (
                        <DropdownMenuItem
                          key={opt.value}
                          onClick={() =>
                            void commitField("defaultKeepAlive", opt.value)
                          }
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span>{opt.label}</span>
                          {active && <Check className="size-3.5 shrink-0" />}
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </section>

          {!embedded ? <Separator /> : null}
          </div>

          <div hidden={!showSection("appearance")}>
          <section className="space-y-5">
            <div>
              <h2 className="text-sm font-semibold">Appearance</h2>
              <p className="text-xs text-muted-foreground">
                Choose how Hearth looks and reads across the workspace.
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <Label className="text-sm">Mode</Label>
              <div
                role="radiogroup"
                aria-label="Color mode"
                className="inline-flex rounded-lg border border-border bg-muted/40 p-1"
              >
                {THEME_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const checked = settings.theme === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      onClick={() => void handleThemeChange(opt.value)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        checked
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <Icon className="size-3.5" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Font size */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <Label className="text-sm">Font size</Label>
                <p className="text-xs text-muted-foreground">
                  Adjusts interface and message text size across Hearth.
                </p>
              </div>
              <div
                role="radiogroup"
                aria-label="Font size"
                className="inline-flex rounded-lg border border-border bg-muted/40 p-1"
              >
                {FONT_SIZE_OPTIONS.map((opt) => {
                  const checked = settings.fontSize === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      onClick={() => void handleFontSizeChange(opt.value)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        checked
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div>
                <Label className="text-sm">Color palette</Label>
                <p className="mt-1 text-xs text-muted-foreground">
                  Palette choices adapt to your selected light or dark mode.
                </p>
              </div>
              <div
                role="radiogroup"
                aria-label="Color palette"
                className="grid grid-cols-1 gap-2 sm:grid-cols-3"
              >
                {COLOR_PALETTE_OPTIONS.map((option) => {
                  const checked = settings.colorPalette === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      onClick={() =>
                        void commitField("colorPalette", option.value)
                      }
                      className={cn(
                        "flex items-center justify-between rounded-lg border px-3 py-2.5 text-left text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        checked
                          ? "border-primary bg-accent/50 text-foreground"
                          : "border-border text-muted-foreground hover:bg-accent/40 hover:text-foreground"
                      )}
                    >
                      <span className="font-medium">{option.label}</span>
                      <span className="flex gap-1" aria-hidden="true">
                        {option.colors.map((color) => (
                          <span
                            key={color}
                            className="size-3 rounded-full border border-foreground/10"
                            style={{ backgroundColor: color }}
                          />
                        ))}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div>
                <Label className="text-sm">Interface font</Label>
                <p className="mt-1 text-xs text-muted-foreground">
                  Used for navigation, messages, and settings.
                </p>
              </div>
              <div
                role="radiogroup"
                aria-label="Interface font"
                className="flex flex-wrap gap-2"
              >
                {UI_FONT_OPTIONS.map((option) => {
                  const checked = settings.uiFont === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      onClick={() => void commitField("uiFont", option.value)}
                      className={cn(
                        "rounded-lg border px-3 py-2 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        checked
                          ? "border-primary bg-accent/50 text-foreground"
                          : "border-border text-muted-foreground hover:bg-accent/40 hover:text-foreground"
                      )}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div>
                <Label className="text-sm">Code font</Label>
                <p className="mt-1 text-xs text-muted-foreground">
                  Used for code blocks and inline code.
                </p>
              </div>
              <div
                role="radiogroup"
                aria-label="Code font"
                className="flex flex-wrap gap-2"
              >
                {CODE_FONT_OPTIONS.map((option) => {
                  const checked = settings.codeFont === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      onClick={() => void commitField("codeFont", option.value)}
                      className={cn(
                        "rounded-lg border px-3 py-2 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        checked
                          ? "border-primary bg-accent/50 text-foreground"
                          : "border-border text-muted-foreground hover:bg-accent/40 hover:text-foreground"
                      )}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              aria-label="Typography preview"
              className="rounded-lg border border-border bg-background p-3"
            >
              <p className="text-sm leading-relaxed">
                The quick brown fox jumps over the lazy dog.
              </p>
              <code className="mt-2 block font-mono text-xs text-muted-foreground">
                const theme = &quot;made for you&quot;;
              </code>
            </div>

            {/* Sidebar Collapsed */}
            <div className="flex items-center justify-between gap-4">
              <div>
                <Label htmlFor="sidebar-collapsed" className="text-sm">
                  Collapse sidebar
                </Label>
                <p className="text-xs text-muted-foreground">
                  Hide the desktop conversation sidebar by default.
                </p>
              </div>
              <Switch
                id="sidebar-collapsed"
                checked={settings.sidebarCollapsed}
                onCheckedChange={(checked) => {
                  void commitField("sidebarCollapsed", checked);
                }}
              />
            </div>
          </section>

          {!embedded ? <Separator /> : null}
          </div>

          <div hidden={!showSection("advanced")}>
            {/* Data & Backup */}
            <div className="flex items-center justify-between gap-4 pt-1">
            <div>
              <p className="text-sm font-medium">Backup all data</p>
              <p className="text-xs text-muted-foreground">
                Download a ZIP archive containing your full{" "}
                <code className="font-mono">hearth.db</code> SQLite database and
                export metadata.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                window.location.assign("/api/export");
              }}
              className="gap-1.5"
            >
              <Download className="size-3.5" />
              Backup Data (.zip)
            </Button>
          </div>

          <Separator />

          {/* Reset */}
          <div className="flex items-center justify-between gap-4 pt-1">
            <div>
              <p className="text-sm font-medium">Reset settings</p>
              <p className="text-xs text-muted-foreground">
                Restore all preferences and model defaults to their initial
                values.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isAtDefaults || saveState === "saving"}
              onClick={() => void handleReset()}
              className="gap-1.5 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              <RotateCcw className="size-3.5" />
              Reset all to defaults
            </Button>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}
