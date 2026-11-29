<!-- auto-mas:i18n
{
  "display_name_i18n": {
    "zh_CN": "运行总览",
    "en": "Running overview",
    "ja": "稼働状況"
  },
  "description_i18n": {
    "zh_CN": "在工具页预览模拟器和桌面分身。",
    "en": "Preview running emulators and the connected desktop session in Tools.",
    "ja": "ツールでエミュレーターとデスクトップセッションをプレビューします。"
  },
  "tags_i18n": {
    "zh_CN": [
      "工具"
    ],
    "en": [
      "Tools"
    ],
    "ja": [
      "ツール"
    ]
  }
}
-->

# 运行总览

![工具页的运行总览，使用演示画面](docs/images/overview.png)

在 MAS 插件管理中启用「运行总览」，然后打开「工具 → 运行总览」。在「预览对象」里可以单独关闭或恢复一张卡片。点击桌面分身画面可打开已连接的分身窗口。

需要包含 [AUTO-MAS #2273](https://github.com/AUTO-MAS-Project/AUTO-MAS/pull/2273) 的 Windows 桌面端。模拟器预览由对应的 MuMu、雷电或 ModAVD 适配器提供。桌面分身预览需要已连接的 Windows 子会话。

在仓库根目录运行 `uv build --wheel` 可在 `dist/` 生成插件包。源码调试时也可以把本仓库放入隔离数据目录的 `plugins/`，再在插件管理中启用。
