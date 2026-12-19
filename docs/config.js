import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

// ------------- Configuración -------------
export const MT_CONFIG = {
  SUPABASE_URL: "https://eemqyrysdgasfjlitads.supabase.co",
  SUPABASE_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVlbXF5cnlzZGdhc2ZqbGl0YWRzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM3MjA0NDUsImV4cCI6MjA4OTI5NjQ0NX0.UiyZLqhXSQ1Z_FoL006PDrDYKXbr_pxCOugYTulhdPY",
  CLOUDINARY: {
    CLOUD_NAME: "dzklt0a5u",
    UPLOAD_PRESET: "Menutech",
    MAX_UPLOAD_DIMENSION: 1920,
    UPLOAD_QUALITY: 0.82
  }
};
if (typeof window !== "undefined") {
  window.MT_CONFIG = MT_CONFIG;
}

// ------------- Supabase -------------
export const sb = createClient(MT_CONFIG.SUPABASE_URL, MT_CONFIG.SUPABASE_KEY);

// ------------- Constantes de la aplicación -------------
export const CLOUDINARY = {
  CLOUD_NAME: "dp776nphp",
  UPLOAD_PRESET: "vit0x7dr"
};
export const TABLE = "avances";
export const OBS_TABLE = "avances_observations";
export const NOTE_REFERENCE_WIDTH = 900;
