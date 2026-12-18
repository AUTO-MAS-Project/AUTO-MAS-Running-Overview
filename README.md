<!-- auto-mas:i18n
{
  "display_name_i18n": {
    "zh_CN": "运行总览",
    "en": "Running overview",
    "ja": "稼働状況"
  },
  "description_i18n": {
    "zh_CN": "在 Windows 桌面端预览运行中的模拟器和已连接的桌面分身，可选择显示哪些画面。",
    "en": "Preview running emulators and the connected desktop session in the Windows app. Choose which previews to show.",
    "ja": "Windows 版で実行中のエミュレーターと接続中のデスクトップセッションをプレビューし、表示する画面を選択できます。"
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

当前开发版需要配套 `auto-mas-core==5.10.0b2.dev6` 的 Windows 桌面端。预览画面仅通过[本机预览接口](https://github.com/AUTO-MAS-Project/AUTO-MAS/pull/2273)读取。CI 会按 `pyproject.toml` 中的依赖匹配主仓的 `sdk/v*` 标签。

首次使用新版时默认显示所有可用的预览对象，不导入旧版插件中隐藏的对象。之后的选择保存在运行总览自己的工具配置中。停用插件会清除这份工具配置，再次启用时恢复默认显示。

模拟器卡片从对应的 MuMu、雷电或 ModAVD 适配器读取单帧，桌面分身卡片显示当前已连接的整个 Windows 子会话。

在仓库根目录运行 `uv build --wheel` 可在 `dist/` 生成插件包。源码调试时也可以把本仓库放入隔离数据目录的 `plugins/`，再在插件管理中启用。

宿主已按开发文档准备 E2E 环境后，运行 `python tests/run_host_e2e.py <宿主源码目录> <wheel路径>` 验证实际安装、工具页启停与按需取帧。

## 发布到 PyPI

手动运行 `publish.yml` 只做验收。演练和发布都按插件的 `auto-mas-core` 声明匹配主仓的 `sdk/v*` 标签，允许依赖开发版 SDK（`.devN`）发包。发布前请完成演练并核对 PyPI 可信发布者配置。

正式发布使用指向 `main` 已有提交的 `v<版本>` 标签，版本必须与 `pyproject.toml` 一致。工作流核对仓库 ID、安装测试和双平台合规报告后，通过 `pypi` 环境上传 `auto-mas-running-overview` 的 wheel 和源码包，随后创建 GitHub Release。
