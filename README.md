<!-- auto-mas:i18n
{
  "display_name_i18n": {
    "zh_CN": "运行总览",
    "en": "Running overview",
    "ja": "稼働状況"
  },
  "description_i18n": {
    "zh_CN": "在工具页预览模拟器和桌面分身。请使用包含本机预览接口的 dev 桌面端，或升级至 5.10.0-beta.2 及以上版本。",
    "en": "Preview emulators and the connected desktop session in Tools. Use a dev desktop build with local preview support or upgrade to 5.10.0-beta.2 or later.",
    "ja": "ツールでエミュレーターとデスクトップセッションをプレビューします。ローカルプレビューに対応する dev 版か、5.10.0-beta.2 以降のデスクトップ版を使用してください。"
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

运行总览需要 Windows 桌面端提供[本机预览接口](https://github.com/AUTO-MAS-Project/AUTO-MAS/pull/2273)。使用 v5.10.0-beta.1 桌面端时，插件会提示升级。测试源码开发版时，请按 `pyproject.toml` 中的 `auto-mas-core` 依赖选择宿主。CI 会自动匹配主仓的 `sdk/v*` 标签。

模拟器卡片从对应的 MuMu、雷电或 ModAVD 适配器读取单帧，桌面分身卡片显示当前已连接的整个 Windows 子会话。

在仓库根目录运行 `uv build --wheel` 可在 `dist/` 生成插件包。源码调试时也可以把本仓库放入隔离数据目录的 `plugins/`，再在插件管理中启用。

宿主已按开发文档准备 E2E 环境后，运行 `python tests/run_host_e2e.py <宿主源码目录> <wheel路径>` 验证实际安装、工具页启停与按需取帧。

## 发布到 PyPI

手动运行 `publish.yml` 只做验收。依赖锁定到 `.devN` 时，勾选 `dev_host` 使用对应的开发宿主演练。正式发布前，需确认 SDK 依赖能匹配已发行的宿主，核对 PyPI 可信发布者配置，并在不勾选 `dev_host` 的情况下通过验收。

正式发布使用指向 `main` 已有提交的 `v<版本>` 标签，版本必须与 `pyproject.toml` 一致。工作流核对仓库 ID、安装测试和双平台合规报告后，通过 `pypi` 环境上传 `auto-mas-running-overview` 的 wheel 和源码包，随后创建 GitHub Release。
