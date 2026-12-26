import type { TextInputProps } from "react-native";
import type { PluginImage } from "./images";

export interface PluginTextInputProps extends TextInputProps {
  onPasteImages?: (images: PluginImage[]) => void;
  autocompleteAgent?: { agentId: string; hostId?: string };
}
