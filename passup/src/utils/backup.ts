import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

/** Save the backup file, or share it on a phone. */
export async function shareBackup(backup: unknown): Promise<void> {
  const name = `passup-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const text = JSON.stringify(backup, null, 2);

  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(
      new Blob([text], { type: 'application/json' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
    return;
  }

  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  file.write(text);
  try {
    await Sharing.shareAsync(file.uri, {
      mimeType: 'application/json',
      dialogTitle: 'Save your PassUp backup',
    });
  } catch (error) {
    file.delete();
    throw error;
  }
}

/** Returns the parsed file, or null when the user cancels. */
export async function pickBackup(): Promise<unknown | null> {
  const result = await DocumentPicker.getDocumentAsync({
    // Some Android file managers do not label .json files correctly.
    type: '*/*',
    copyToCacheDirectory: true,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  const text =
    Platform.OS === 'web'
      ? await asset.file!.text()
      : await new File(asset.uri).text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('This file is not a PassUp backup.');
  }
}

/** Returns the text of a password CSV, or null when the user cancels. */
export async function pickCsv(): Promise<string | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: true,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (Platform.OS === 'web') return asset.file!.text();
  const copy = new File(asset.uri);
  try {
    return await copy.text();
  } finally {
    // The copy holds every password in plain text.
    try {
      copy.delete();
    } catch {
      // Already gone.
    }
  }
}
