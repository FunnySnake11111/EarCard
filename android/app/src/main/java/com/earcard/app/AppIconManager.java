package com.earcard.app;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 安全切换 Android 桌面入口别名：先记录目标别名，在应用退到后台（onStop）时
 * 先启用目标 alias 再停用其余 alias，避免部分桌面立即杀进程导致闪退。
 */
public final class AppIconManager {

    private static final String PREFS = "earcard_app_icon";
    private static final String KEY_DESIRED_ALIAS = "desired_alias";
    private static final String DEFAULT_TONE = "ivory-vermilion";
    private static final String DEFAULT_ALIAS = "com.earcard.app.LauncherIvory";

    private static final Map<String, String> TONE_TO_ALIAS;
    static {
        Map<String, String> map = new LinkedHashMap<>();
        map.put("ivory-vermilion", "com.earcard.app.LauncherIvory");
        map.put("studio-red", "com.earcard.app.LauncherStudioRed");
        map.put("stone-red", "com.earcard.app.LauncherStoneRed");
        map.put("stone-amber", "com.earcard.app.LauncherStoneAmber");
        map.put("studio-dark", "com.earcard.app.LauncherStudioDark");
        map.put("vinyl-teal", "com.earcard.app.LauncherVinylTeal");
        TONE_TO_ALIAS = Collections.unmodifiableMap(map);
    }

    private AppIconManager() {}

    public static String resolveTone(String rawTone) {
        if (rawTone != null && TONE_TO_ALIAS.containsKey(rawTone)) {
            return rawTone;
        }
        return DEFAULT_TONE;
    }

    private static boolean isAliasEnabled(PackageManager pm, Context ctx, String aliasName) {
        int state = pm.getComponentEnabledSetting(new ComponentName(ctx, aliasName));
        if (state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED) {
            return true;
        }
        return state == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT && DEFAULT_ALIAS.equals(aliasName);
    }

    private static boolean isSoleActiveAlias(PackageManager pm, Context ctx, String targetAlias) {
        for (String alias : TONE_TO_ALIAS.values()) {
            boolean enabled = isAliasEnabled(pm, ctx, alias);
            if (alias.equals(targetAlias) && !enabled) return false;
            if (!alias.equals(targetAlias) && enabled) return false;
        }
        return true;
    }

    public static boolean queueTone(Context ctx, String rawTone) {
        String tone = resolveTone(rawTone);
        String desiredAlias = TONE_TO_ALIAS.get(tone);
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_DESIRED_ALIAS, desiredAlias).apply();
        try {
            return !isSoleActiveAlias(ctx.getPackageManager(), ctx, desiredAlias);
        } catch (Throwable ignored) {
            return true;
        }
    }

    public static void applyPendingIfNeeded(Context ctx) {
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String desiredAlias = prefs.getString(KEY_DESIRED_ALIAS, DEFAULT_ALIAS);
            if (!TONE_TO_ALIAS.containsValue(desiredAlias)) {
                desiredAlias = DEFAULT_ALIAS;
            }
            PackageManager pm = ctx.getPackageManager();
            if (isSoleActiveAlias(pm, ctx, desiredAlias)) {
                return;
            }
            // 先启用目标 alias，再停用其余 5 个，确保任意时刻桌面入口始终有效
            pm.setComponentEnabledSetting(
                new ComponentName(ctx, desiredAlias),
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                PackageManager.DONT_KILL_APP
            );
            for (String alias : TONE_TO_ALIAS.values()) {
                if (!alias.equals(desiredAlias)) {
                    pm.setComponentEnabledSetting(
                        new ComponentName(ctx, alias),
                        PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                        PackageManager.DONT_KILL_APP
                    );
                }
            }
        } catch (Throwable ignored) {
            // 部分定制 ROM 限制动态切换入口时不崩溃
        }
    }
}
