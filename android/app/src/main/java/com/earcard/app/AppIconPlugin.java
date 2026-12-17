package com.earcard.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** 接收前端配色变更通知，排队在应用退入后台时切换匹配的桌面图标。 */
@CapacitorPlugin(name = "AppIcon")
public class AppIconPlugin extends Plugin {

    @PluginMethod
    public void setTone(PluginCall call) {
        String rawTone = call.getString("tone", "ivory-vermilion");
        String resolved = AppIconManager.resolveTone(rawTone);
        boolean queued = AppIconManager.queueTone(getContext(), resolved);
        JSObject ret = new JSObject();
        ret.put("queued", queued);
        ret.put("tone", resolved);
        call.resolve(ret);
    }
}
