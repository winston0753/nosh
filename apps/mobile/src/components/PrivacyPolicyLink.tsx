/** Opens the privacy policy in the browser; renders nothing until its address is set. */

import * as Linking from 'expo-linking';
import React from 'react';
import { Alert, Text, TouchableOpacity, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { PRIVACY_POLICY_LABEL, privacyPolicyUrl } from '../privacyPolicy';

interface Props {
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  /** Injected in tests; defaults to the build's setting. */
  url?: string | null;
}

export default function PrivacyPolicyLink({ style, textStyle, url = privacyPolicyUrl }: Props) {
  if (!url) return null;
  const open = () => {
    Linking.openURL(url).catch(() =>
      Alert.alert('Could not open the privacy policy', 'Please try again.'),
    );
  };
  return (
    <TouchableOpacity accessibilityRole="link" style={style} onPress={open}>
      <Text style={textStyle}>{PRIVACY_POLICY_LABEL}</Text>
    </TouchableOpacity>
  );
}
