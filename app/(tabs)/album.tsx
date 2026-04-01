import { Latte } from '@/constants/theme';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { StyleSheet, Text, View } from 'react-native';

export default function AlbumScreen() {
    return (
        <View style={styles.container}>
            <MaterialIcons
                name="photo-library"
                size={64}
                color={Latte.surface1}
                accessibilityLabel="Photo library icon"
            />
            <Text style={styles.title}>Album</Text>
            <Text style={styles.subtitle}>Coming in the next milestone ✨</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: Latte.base,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
    },
    title: {
        fontSize: 20,
        fontWeight: '600',
        color: Latte.text,
    },
    subtitle: {
        fontSize: 14,
        color: Latte.overlay0,
    },
});
