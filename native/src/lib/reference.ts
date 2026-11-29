import { supabase } from "./supabase";

export interface City {
  id: string;
  name_ar: string;
}
export interface Area {
  id: string;
  city_id: string;
  name_ar: string;
}

let cityList: Promise<City[]> | null = null;
let areaList: Promise<Area[]> | null = null;

/** The active cities, asked once per app run (they rarely change). */
export function cities(): Promise<City[]> {
  cityList ??= Promise.resolve(supabase().from("cities").select("id, name_ar").eq("is_active", true).order("sort_order")).then(({ data, error }) => {
    if (error) cityList = null;
    return (data ?? []) as City[];
  });
  return cityList;
}

/** The areas of every city, asked once per app run. */
export function areas(): Promise<Area[]> {
  areaList ??= Promise.resolve(supabase().from("areas").select("id, city_id, name_ar").order("name_ar")).then(({ data, error }) => {
    if (error) areaList = null;
    return (data ?? []) as Area[];
  });
  return areaList;
}
