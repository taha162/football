import { useEffect, useState } from "react";
import { View } from "react-native";
import * as Location from "expo-location";
import { areas as loadAreas, cities as loadCities, type Area, type City } from "../lib/reference";
import { st } from "../lib/texts";
import { FACILITIES, FORMATS, SURFACES, type VenueInput } from "../lib/venue-manage";
import { Panel, SmallButton } from "./bits";
import { Choice } from "./choice";
import { FormRow, Input, Toggle } from "./form";
import { Button, Notice, T } from "./kit";
import { Select } from "./select";

export interface Court {
  surface: string;
  formats: string[];
  price: string;
  is_covered: boolean;
  has_lights: boolean;
}

export interface BookingSettings {
  auto_confirm: boolean;
  buffer_minutes: number;
  min_notice_minutes: number;
  max_advance_days: number;
  cancellation_deadline_hours: number;
  cancellation_policy?: string;
}

const num = (s: string) => s.replace(/[^\d]/g, "");

/**
 * A venue's details (the site's VenueForm): name, place, coordinates (or
 * «موقعي الحالي» while standing at the venue), contacts, description,
 * facilities; a new venue also says how many courts it has (one: its
 * details come here); an existing one has its booking settings.
 */
export function VenueForm({
  initial,
  settings: initialSettings,
  creating,
  busy,
  error,
  onSubmit,
}: {
  initial: VenueInput;
  settings?: BookingSettings;
  creating?: boolean;
  busy: boolean;
  error: string | null;
  onSubmit: (v: VenueInput, extra: { several: boolean; court: Court; settings?: BookingSettings }) => void;
}) {
  const [v, setV] = useState(initial);
  const [coords, setCoords] = useState({ lat: initial.latitude != null ? String(initial.latitude) : "", lng: initial.longitude != null ? String(initial.longitude) : "" });
  const [several, setSeveral] = useState(false);
  const [court, setCourt] = useState<Court>({ surface: "artificial_turf", formats: ["5v5"], price: "", is_covered: false, has_lights: true });
  const [settings, setSettings] = useState<BookingSettings | undefined>(initialSettings);
  const [cityList, setCityList] = useState<City[]>([]);
  const [areaList, setAreaList] = useState<Area[]>([]);
  const [locating, setLocating] = useState(false);
  const set = (p: Partial<VenueInput>) => setV((x) => ({ ...x, ...p }));
  useEffect(() => {
    void loadCities().then(setCityList);
    void loadAreas().then(setAreaList);
  }, []);
  const cityAreas = areaList.filter((a) => a.city_id === v.city_id);
  const here = async () => {
    setLocating(true);
    try {
      const { granted } = await Location.requestForegroundPermissionsAsync();
      if (granted) {
        const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        setCoords({ lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) });
      }
    } finally {
      setLocating(false);
    }
  };
  const valid = v.name.trim().length >= 2 && v.city_id && (!creating || several || Number(num(court.price)) > 0);

  return (
    <View style={{ gap: 16 }}>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <FormRow label={st("venueForm.name")}>
        <Input value={v.name} onChangeText={(name) => set({ name })} maxLength={100} accessibilityLabel={st("venueForm.name")} />
      </FormRow>
      <FormRow label={st("teams.city")}>
        <Select title={st("teams.city")} options={cityList.map((c) => ({ value: c.id, label: c.name_ar }))} value={v.city_id || null} onChange={(c) => set({ city_id: c as string, area_id: undefined })} />
      </FormRow>
      {cityAreas.length ? (
        <FormRow label={st("teams.area")}>
          <Select title={st("teams.area")} options={[{ value: "", label: st("teams.anyArea") }, ...cityAreas.map((a) => ({ value: a.id, label: a.name_ar }))]} value={v.area_id ?? ""} onChange={(a) => set({ area_id: (a as string) || undefined })} />
        </FormRow>
      ) : null}
      <FormRow label={st("venueForm.address")}>
        <Input value={v.address ?? ""} onChangeText={(address) => set({ address })} maxLength={300} accessibilityLabel={st("venueForm.address")} />
      </FormRow>
      <FormRow label={`${st("venueForm.latitude")} / ${st("venueForm.longitude")}`} hint={st("venueForm.coordsHint")}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Input value={coords.lat} onChangeText={(lat) => setCoords({ ...coords, lat })} keyboardType="numbers-and-punctuation" placeholder="36.34" accessibilityLabel={st("venueForm.latitude")} style={{ direction: "ltr" }} />
          </View>
          <View style={{ flex: 1 }}>
            <Input value={coords.lng} onChangeText={(lng) => setCoords({ ...coords, lng })} keyboardType="numbers-and-punctuation" placeholder="43.13" accessibilityLabel={st("venueForm.longitude")} style={{ direction: "ltr" }} />
          </View>
        </View>
        <SmallButton icon="locate" label={locating ? st("messages.locating") : "أنا في الملعب الآن: موقعي الحالي"} onPress={() => void here()} disabled={locating} />
      </FormRow>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <FormRow label={st("venueForm.phone")}>
            <Input value={v.phone ?? ""} onChangeText={(phone) => set({ phone })} keyboardType="phone-pad" maxLength={20} accessibilityLabel={st("venueForm.phone")} style={{ direction: "ltr" }} />
          </FormRow>
        </View>
        <View style={{ flex: 1 }}>
          <FormRow label={st("venueForm.whatsapp")}>
            <Input value={v.whatsapp ?? ""} onChangeText={(whatsapp) => set({ whatsapp })} keyboardType="phone-pad" maxLength={20} accessibilityLabel={st("venueForm.whatsapp")} style={{ direction: "ltr" }} />
          </FormRow>
        </View>
      </View>
      <T muted style={{ fontSize: 12, marginTop: -8 }}>{st("venueForm.phoneHint")}</T>
      <FormRow label={st("venueForm.description")}>
        <Input value={v.description ?? ""} onChangeText={(description) => set({ description })} multiline maxLength={2000} accessibilityLabel={st("venueForm.description")} />
      </FormRow>
      <FormRow label={st("venueForm.facilities")}>
        <Choice multiple title={st("venueForm.facilities")} options={FACILITIES.map((f) => ({ value: f, label: st(`venuePage.facility.${f}`) }))} value={v.facilities} onChange={(f) => set({ facilities: f as string[] })} />
      </FormRow>

      {creating ? (
        <Panel style={{ gap: 14 }}>
          <FormRow label={st("venueForm.courts")} hint={several ? st("venueForm.courtsSeveralHint") : undefined}>
            <Choice options={[{ value: "one", label: st("venueForm.courtsOne") }, { value: "several", label: st("venueForm.courtsSeveral") }]} value={several ? "several" : "one"} onChange={(x) => setSeveral(x === "several")} />
          </FormRow>
          {!several ? (
            <>
              <T weight="bold">{st("venueForm.courtDetails")}</T>
              <FormRow label={st("venueDashboard.pricePerHour")} hint={st("venueDashboard.currencyHint")}>
                <Input value={court.price} onChangeText={(price) => setCourt({ ...court, price: num(price) })} keyboardType="number-pad" maxLength={9} accessibilityLabel={st("venueDashboard.pricePerHour")} />
              </FormRow>
              <FormRow label={st("venueDashboard.surface")}>
                <Choice options={SURFACES.map((s) => ({ value: s, label: st(`venuePage.surface.${s}`) }))} value={court.surface} onChange={(s) => setCourt({ ...court, surface: s as string })} />
              </FormRow>
              <FormRow label={st("venueDashboard.formats")}>
                <Choice multiple options={FORMATS.map((f) => ({ value: f, label: f.replace("v", " × ") }))} value={court.formats} onChange={(f) => setCourt({ ...court, formats: f as string[] })} />
              </FormRow>
              <Toggle label={st("venuePage.covered")} value={court.is_covered} onChange={(is_covered) => setCourt({ ...court, is_covered })} />
              <Toggle label={st("venuePage.lights")} value={court.has_lights} onChange={(has_lights) => setCourt({ ...court, has_lights })} />
            </>
          ) : null}
        </Panel>
      ) : null}

      {settings ? (
        <Panel style={{ gap: 14 }}>
          <T weight="bold" style={{ fontSize: 16 }}>{st("venueForm.bookingSettings")}</T>
          <T muted style={{ fontSize: 13 }}>{st("venueForm.bookingInSite")}</T>
          {(
            [
              ["buffer_minutes", "venueForm.buffer", "venueForm.bufferHint"],
              ["min_notice_minutes", "venueForm.minNotice", undefined],
              ["max_advance_days", "venueForm.maxAdvance", undefined],
              ["cancellation_deadline_hours", "venueForm.cancellationDeadline", undefined],
            ] as const
          ).map(([k, label, hint]) => (
            <FormRow key={k} label={st(label)} hint={hint ? st(hint) : undefined}>
              <Input value={String(settings[k])} onChangeText={(t) => setSettings({ ...settings, [k]: Number(num(t)) || 0 })} keyboardType="number-pad" maxLength={5} accessibilityLabel={st(label)} />
            </FormRow>
          ))}
          <Toggle label={st("venueForm.autoConfirm")} value={settings.auto_confirm} onChange={(auto_confirm) => setSettings({ ...settings, auto_confirm })} />
          <FormRow label={st("venueForm.cancellationPolicy")}>
            <Input value={settings.cancellation_policy ?? ""} onChangeText={(cancellation_policy) => setSettings({ ...settings, cancellation_policy })} multiline maxLength={1000} accessibilityLabel={st("venueForm.cancellationPolicy")} />
          </FormRow>
        </Panel>
      ) : null}

      <Button
        label={creating ? st("venueForm.create") : st("venueForm.save")}
        busy={busy}
        disabled={!valid}
        onPress={() =>
          onSubmit(
            {
              ...v,
              name: v.name.trim(),
              description: v.description?.trim() || undefined,
              address: v.address?.trim() || undefined,
              phone: v.phone?.trim() || undefined,
              whatsapp: v.whatsapp?.trim() || undefined,
              latitude: coords.lat.trim() ? Number(coords.lat) : undefined,
              longitude: coords.lng.trim() ? Number(coords.lng) : undefined,
            },
            { several, court, settings },
          )
        }
      />
    </View>
  );
}
