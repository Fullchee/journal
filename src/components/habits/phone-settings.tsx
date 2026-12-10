import { clockLabel, type Alarm, type Phone, type PhoneSetting } from "@/core";
import { Button, Switch, Text, TimeField } from "@/ui";
import { View } from "react-native";

import { StatusText } from "@/components/status-text";
import { usePhones, useSetPhoneSetting, type PhoneSettingChange } from "@/lib/data/phones";
import { thisPhoneDevice } from "@/lib/phones/this-phone-device";

interface PhoneRowProps {
  phone: Phone;
  alarm: Alarm;
  setting: PhoneSetting | undefined;
  isThisPhone: boolean;
  save: (setting: PhoneSettingChange["setting"]) => void;
}

function PhoneRow({ phone, alarm, setting, isThisPhone, save }: PhoneRowProps) {
  const name = isThisPhone ? `${phone.name} (This phone)` : phone.name;
  const rings = setting?.time !== null;
  const time = setting?.time ?? alarm.time;

  return (
    <View className="gap-1">
      <Switch
        aria-label={`Rings on ${phone.name}`}
        checked={rings}
        onCheckedChange={(on) => save(on ? null : { time: null })}
      >
        {name}
      </Switch>
      {rings && (
        <View className="flex-row items-center gap-2">
          <TimeField
            label={`Time on ${phone.name}`}
            value={time}
            onChange={(picked) => save(picked === alarm.time ? null : { time: picked })}
          />
          {setting === undefined ? (
            <Text variant="muted">The Habit's time</Text>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Use the Habit's time on ${phone.name}`}
              onPress={() => save(null)}
            >
              <Text>{`Use ${clockLabel(alarm.time)}`}</Text>
            </Button>
          )}
        </View>
      )}
    </View>
  );
}

/**
 * Where a saved Habit's Alarm rings, one row per Phone. Each change saves at once, apart from the form, and reaches the
 * other Phone when it next syncs. Hidden with one Phone: its Alarm is the Habit's.
 */
export function PhoneSettings({ habitId, alarm }: { habitId: string; alarm: Alarm }) {
  const { data } = usePhones();
  const setSetting = useSetPhoneSetting();

  if (data === undefined || data.phones.length < 2) return null;
  const here = thisPhoneDevice();

  return (
    <View className="gap-3">
      <Text variant="muted">Rings on</Text>
      {data.phones.map((phone) => (
        <PhoneRow
          key={phone.device}
          phone={phone}
          alarm={alarm}
          setting={data.settings.find(
            (setting) => setting.habitId === habitId && setting.device === phone.device,
          )}
          isThisPhone={phone.device === here}
          save={(setting) => setSetting.mutate({ habitId, device: phone.device, setting })}
        />
      ))}
      {setSetting.isError && <StatusText tone="error">Couldn't save. Try again.</StatusText>}
    </View>
  );
}
