"""按宿主实际提供的本地预览能力选择插件入口。"""

from importlib.util import find_spec
from inspect import signature

from auto_mas_core import ExtensionPlugin, PluginPrecheckError, plugin_route

if (
    "local_tool" in signature(plugin_route).parameters
    and find_spec("auto_mas_core.desktop_session") is not None
):
    from .overview import RunningOverview as _SelectedPlugin
else:

    class PreviewUnavailable(ExtensionPlugin):
        async def pre_enable(self) -> None:
            # 旧版宿主只显示异常文本，使用插件市场中当前语言的宿主要求。
            raise PluginPrecheckError(self.record.compute_description())

    _SelectedPlugin = PreviewUnavailable

PLUGIN = _SelectedPlugin
