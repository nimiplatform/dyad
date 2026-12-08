export function DyadModelSettings({
  variant = "compact",
}: {
  variant?: "compact" | "all";
} = {}) {
  const language = navigator.language.startsWith("zh") ? "zh" : "en";
  if (variant === "compact") {
    return <nimi-model-pill slot-id="main" />;
  }
  return (
    <div className="space-y-3" data-testid="dyad-model-settings">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 p-3">
        <div>
          <div className="text-sm font-medium text-foreground">
            {language === "zh" ? "对话与代码生成" : "Chat & Code Generation"}
          </div>
          <p className="text-xs text-muted-foreground">
            {language === "zh"
              ? "在对话中规划、生成并修改应用代码。"
              : "Build, plan, and revise applications in Dyad chat."}
          </p>
        </div>
        <nimi-model-pill slot-id="main" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 p-3">
        <div>
          <div className="text-sm font-medium text-foreground">
            {language === "zh" ? "代码语义搜索" : "Semantic Code Search"}
          </div>
          <p className="text-xs text-muted-foreground">
            {language === "zh"
              ? "使用嵌入模型检索相关项目文件。"
              : "Rank eligible project files with an embedding model."}
          </p>
        </div>
        <nimi-model-pill slot-id="embed" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 p-3">
        <div>
          <div className="text-sm font-medium text-foreground">
            {language === "zh" ? "图片生成" : "Image Generation"}
          </div>
          <p className="text-xs text-muted-foreground">
            {language === "zh"
              ? "为应用项目生成图片资源。"
              : "Generate image assets for Dyad projects."}
          </p>
        </div>
        <nimi-model-pill slot-id="image" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 p-3">
        <div>
          <div className="text-sm font-medium text-foreground">
            {language === "zh" ? "语音转写" : "Voice Dictation"}
          </div>
          <p className="text-xs text-muted-foreground">
            {language === "zh"
              ? "将录制的语音需求转写为文字。"
              : "Transcribe recorded voice prompts into text."}
          </p>
        </div>
        <nimi-model-pill slot-id="transcribe" />
      </div>
    </div>
  );
}
