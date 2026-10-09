import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { useCallback, useEffect, useMemo, useState } from "react";
import { prepareImageForStorage } from "../lib/storage";
import {fetchPortalSettingRows,saveAdminPortalSettingRows} from '../../services/portalApi';
import {readCustomizerPreview} from '../../shared/portalPreview';

// ============================================================
// TYPES
// ============================================================

export interface StoreSetting {
  id: string;
  key: string;
  value: string | null;
  created_at: string;
  updated_at: string;
}

export interface SettingsMap {
  [key: string]: string;
}

// ============================================================
// QUERY: Fetch all store settings
// ============================================================

function useAllStoreSettings() {
  return useQuery({
    queryKey: ["store-customization"],
    queryFn: fetchPortalSettingRows,
    staleTime: 1000 * 60 * 5, // 5 min cache
  });
}

// ============================================================
// MUTATION: Upsert (create or update) settings
// ============================================================

function useUpsertSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (entries: { key: string; value: string }[]) => {
      const session = await supabase?.auth.getSession();
      return saveAdminPortalSettingRows(session?.data.session?.access_token || '',entries);
    },
    onMutate: () => qc.cancelQueries({queryKey:["store-customization"]}),
    onSuccess: (rows) => {
      qc.setQueryData(["store-customization"],rows);
      qc.invalidateQueries({ queryKey: ["store-settings"] });
    },
  });
}

// ============================================================
// UPLOAD: Image to store-assets bucket
// ============================================================

export async function uploadStoreAsset(
  file: File,
  path: string
): Promise<string> {
  const video=file.type==='video/mp4'||file.type==='video/webm';
  if(file.size>(video?3*1024*1024:1024*1024))throw new Error(video?'Use um vídeo de até 3 MB.':'Use uma imagem de até 1 MB.');
  if(video){
    const bytes=new Uint8Array(await file.arrayBuffer());let binary='';for(const value of bytes)binary+=String.fromCharCode(value);
    const session=await supabase?.auth.getSession();
    const response=await fetch('/api/profile?route=portal-upload',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(session?.data.session?.access_token||'')},body:JSON.stringify({video:'data:'+file.type+';base64,'+btoa(binary)})});
    const data=await response.json();if(!response.ok||!data.url)throw new Error(data.message||'Não foi possível enviar o vídeo.');return data.url;
  }
  const prepared = await prepareImageForStorage(
    file,
    file.type || (file.name.toLowerCase().endsWith(".svg") ? "image/svg+xml" : undefined)
  );
  const bytes = new Uint8Array(await prepared.file.arrayBuffer());
  let binary = ''; for (const value of bytes) binary += String.fromCharCode(value);
  const image = 'data:'+prepared.contentType+';base64,'+btoa(binary);
  const session = await supabase?.auth.getSession();
  const response = await fetch('/api/profile?route=portal-upload', {method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(session?.data.session?.access_token || '')},body:JSON.stringify({image})});
  const data = await response.json();
  if(!response.ok || !data.url) throw new Error(data.message || 'Não foi possível enviar a imagem.');
  return data.url;
}

// ============================================================
// COLOR PALETTE SUGGESTION
// ============================================================

function hexToHsl(hex: string): [number, number, number] {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b);
  let h = 0,
    s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
        break;
      case g:
        h = ((b - r) / d + 2) * 60;
        break;
      case b:
        h = ((r - g) / d + 4) * 60;
        break;
    }
  }
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}

function hslToHex(h: number, s: number, l: number): string {
  s /= 100;
  l /= 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

export function suggestPalette(primaryHex: string) {
  try {
    const [h, s, l] = hexToHsl(primaryHex);
    return {
      complementary: hslToHex((h + 180) % 360, s, l),
      analogous1: hslToHex((h + 30) % 360, s, l),
      analogous2: hslToHex((h + 330) % 360, s, l),
      triadic1: hslToHex((h + 120) % 360, s, l),
      triadic2: hslToHex((h + 240) % 360, s, l),
      lighter: hslToHex(h, s, Math.min(l + 15, 95)),
      darker: hslToHex(h, s, Math.max(l - 15, 10)),
    };
  } catch {
    return null;
  }
}

// ============================================================
// MAIN HOOK (used by StoreCustomizer editor)
// ============================================================

export function useStoreCustomization() {
  const query = useAllStoreSettings();
  const upsert = useUpsertSettings();

  // Convert array to key-value map
  const settingsMap: SettingsMap = useMemo(() => {
    const map: SettingsMap = {};
    if (query.data) {
      for (const s of query.data) {
        if (s.value !== null) map[s.key] = s.value;
      }
    }
    return map;
  }, [query.data]);

  // Get a single setting with fallback
  const getSetting = useCallback(
    (key: string, fallback: string = ""): string => {
      return settingsMap[key] ?? fallback;
    },
    [settingsMap]
  );

  // Save multiple settings at once
  const saveSettings = useCallback(
    async (entries: { key: string; value: string }[]) => {
      await upsert.mutateAsync(entries);
    },
    [upsert]
  );

  return {
    settings: settingsMap,
    rawSettings: query.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    retry: query.refetch,
    getSetting,
    saveSettings,
    isSaving: upsert.isPending,
  };
}

// ============================================================
// LIGHTWEIGHT HOOK FOR STOREFRONT COMPONENTS
// ============================================================

export function useStoreSetting(key: string, fallback: string = ""): string {
  const { data } = useQuery({
    queryKey: ["store-customization"],
    queryFn: fetchPortalSettingRows,
    staleTime: 1000 * 60 * 5,
  });

  return useMemo(() => {
    const found = data?.find((s) => s.key === key);
    return found?.value ?? fallback;
  }, [data, key, fallback]);
}

// ============================================================
// MULTI-KEY HOOK FOR STOREFRONT (PublicSite)
// Listens for postMessage from StoreCustomizer for live preview.
// ============================================================

export function useStoreSettings(): (key: string, fallback?: string) => string {
  const { data } = useQuery({
    queryKey: ["store-customization"],
    queryFn: fetchPortalSettingRows,
    staleTime: 1000 * 60 * 5,
  });

  // Preview overlay: listens for postMessage from StoreCustomizer
  const [preview, setPreview] = useState<Record<string, string>>({});

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      const draft=readCustomizerPreview(event,window.location.origin,window.parent);
      if(draft)setPreview(draft);
    }
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  const map = useMemo(() => {
    const m: Record<string, string> = {};
    if (data) {
      for (const s of data) {
        if (s.value !== null) m[s.key] = s.value;
      }
    }
    return m;
  }, [data]);

  // Merge: preview overrides take priority over saved values
  const merged = useMemo(() => {
    const hasPreview = Object.keys(preview).length > 0;
    if (!hasPreview) return map;
    return { ...map, ...preview };
  }, [map, preview]);

  return useCallback(
    (key: string, fallback: string = ""): string => merged[key] ?? fallback,
    [merged]
  );
}

// ============================================================
// MULTI-KEY HOOK FOR technician APP
// Listens for postMessage from FieldAppCustomizer for live preview.
// ============================================================

export function useFieldAppSettings(): (key: string, fallback?: string) => string {
  const { data } = useQuery({
    queryKey: ["store-customization"],
    queryFn: fetchPortalSettingRows,
    staleTime: 1000 * 60 * 5,
  });

  const [preview, setPreview] = useState<Record<string, string>>({});

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      const draft=readCustomizerPreview(event,window.location.origin,window.parent,'field-customizer-preview');
      if(draft)setPreview(draft);
    }
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  const map = useMemo(() => {
    const m: Record<string, string> = {};
    if (data) {
      for (const s of data) {
        if (s.value !== null) m[s.key] = s.value;
      }
    }
    return m;
  }, [data]);

  const merged = useMemo(() => {
    const hasPreview = Object.keys(preview).length > 0;
    if (!hasPreview) return map;
    return { ...map, ...preview };
  }, [map, preview]);

  return useCallback(
    (key: string, fallback: string = ""): string => merged[`barber_app.${key}`] ?? merged[key] ?? fallback,
    [merged]
  );
}

export function useBarberAppSettings(): (key: string, fallback?: string) => string {
  return useFieldAppSettings();
}
