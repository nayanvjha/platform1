import * as Clipboard from 'expo-clipboard';
import { File, Paths } from 'expo-file-system';
import { router, useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Linking, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { WebView as WebViewType } from 'react-native-webview';
import {
  APP_PAGES_AGENT,
  openAppPage,
  PAGE_HELP,
  readHanded,
  whereTo,
  type AppPageTrouble,
  type Handed,
  type OpenPage,
} from '@/lib/app-pages';
import { signInFlow } from '@/lib/sign-in-flow';
import { color, space } from '@/theme';
import { AppBar } from './AppBar';
import { Button } from './Button';
import { useToast } from './Overlays';
import { loadWebView } from './plans/Plan3DViewer';
import { ErrorState, Skeleton } from './States';
import { Text } from './Text';

/** Null in a build made before the app could show web pages. */
const WebView = loadWebView();

const SAYS: Record<AppPageTrouble | 'old', { title: string; body: string }> = {
  'signed-out': { title: 'Sign in to open this page', body: 'It opens with your Tatva account.' },
  gone: { title: 'This page is not here', body: 'It may have been removed or switched off.' },
  offline: { title: 'You’re offline', body: 'Connect to open this page.' },
  away: { title: 'This page did not open', body: 'Nothing was changed. Try again in a moment.' },
  old: { title: 'Update Tatva to open this page', body: 'This version of the app cannot show it.' },
};

async function handOver(m: Extract<Handed, { type: 'file' }>) {
  const file = new File(Paths.cache, m.name);
  try {
    if (file.exists) file.delete();
    file.write(m.data, { encoding: 'base64' });
    await Sharing.shareAsync(file.uri, { dialogTitle: m.name });
  } finally {
    if (file.exists) file.delete();
  }
}

/**
 * One of Tatva's web pages as a screen of the app, signed in as this member. Back steps back inside
 * the page first. A link to something the app has a screen for opens that screen, and any other
 * address opens outside the app.
 */
export function AppPage({
  title,
  page,
  here,
}: {
  title: string;
  page: string;
  /** This screen's own route, to come back to after signing in. */
  here: string;
}) {
  const web = useRef<WebViewType | null>(null);
  const toast = useToast();
  const [attempt, setAttempt] = useState(0);
  const [at, setAt] = useState<OpenPage | null>(null);
  const [trouble, setTrouble] = useState<AppPageTrouble | null>(null);
  const [shown, setShown] = useState(false);
  const canGoBack = useRef(false);

  useEffect(() => {
    let live = true;
    void openAppPage(page).then((r) => {
      if (!live) return;
      if (typeof r === 'string') setTrouble(r);
      else setAt(r);
    });
    return () => {
      live = false;
    };
  }, [page, attempt]);
  const fail = (why: AppPageTrouble) => {
    canGoBack.current = false;
    setAt(null);
    setShown(false);
    setTrouble(why);
  };
  const again = () => {
    setTrouble(null);
    setAttempt((n) => n + 1);
  };

  const stepBack = useCallback(() => {
    if (!canGoBack.current) return false;
    web.current?.goBack();
    return true;
  }, []);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', stepBack);
    return () => sub.remove();
  }, [stepBack]);
  const leave = () => {
    if (stepBack()) return;
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  /** True when the page itself may show this address. */
  const stays = (url: string, origin: string): boolean => {
    const goes = whereTo(url, origin);
    if (goes.to === 'here') return true;
    if (goes.to === 'signed-out') fail('signed-out');
    // The room the page was opened from may be the screen below: go back to it, not on top of it.
    else if (goes.to === 'app') router.dismissTo(goes.href);
    else if (goes.to === 'out')
      void Linking.openURL(goes.url).catch(() => toast('That link could not be opened.'));
    return false;
  };

  const says = SAYS[WebView ? (trouble ?? 'away') : 'old'];
  return (
    <SafeAreaView style={styles.full} edges={['top', 'bottom', 'left', 'right']}>
      <KeyboardAvoidingView style={styles.full} behavior="padding">
        <AppBar variant="back" title={title} onBack={leave} />
        {trouble || !WebView ? (
          <View style={styles.said}>
            {trouble === 'signed-out' ? (
              <>
                <Text variant="title1" accessibilityRole="header">
                  {says.title}
                </Text>
                <Text tone="secondary">{says.body}</Text>
                <Button
                  label="Sign in"
                  onPress={() => {
                    signInFlow.startGated(`${says.title}.`, here);
                    router.push('/sign-in');
                  }}
                />
              </>
            ) : (
              <ErrorState
                variant={trouble === 'gone' || !WebView ? 'not-available' : 'page'}
                title={says.title}
                message={says.body}
                onRetry={again}
              />
            )}
          </View>
        ) : null}
        {at && WebView && !trouble ? (
          <WebView
            ref={web}
            testID="app-page"
            source={at}
            applicationNameForUserAgent={APP_PAGES_AGENT}
            originWhitelist={['https://*', 'http://*']}
            onShouldStartLoadWithRequest={(r) => r.isTopFrame === false || stays(r.url, at.origin)}
            onNavigationStateChange={(s) => {
              canGoBack.current = s.canGoBack;
              // A page can change its own address without a load, which only shows up here.
              if (!s.loading && whereTo(s.url, at.origin).to !== 'here') {
                if (s.canGoBack) web.current?.goBack();
                stays(s.url, at.origin);
              }
            }}
            injectedJavaScriptBeforeContentLoaded={PAGE_HELP}
            onMessage={(e) => {
              if (!e.nativeEvent.url.startsWith(`${at.origin}/`)) return;
              const m = readHanded(e.nativeEvent.data);
              if (m?.type === 'copy') void Clipboard.setStringAsync(m.text);
              if (m?.type === 'file')
                void handOver(m).catch(() => toast('That file could not be shared.'));
            }}
            onLoadEnd={() => setShown(true)}
            onError={() => fail('away')}
            onHttpError={(e) => {
              const { statusCode, url } = e.nativeEvent;
              // A picture that is missing is not a page that is missing.
              if (whereTo(url, at.origin).to !== 'here' || url.includes('/files/')) return;
              fail(statusCode === 401 ? 'signed-out' : statusCode === 404 ? 'gone' : 'away');
            }}
            onRenderProcessGone={() => fail('away')}
            onContentProcessDidTerminate={() => fail('away')}
            setSupportMultipleWindows={false}
            allowsLinkPreview={false}
            thirdPartyCookiesEnabled={false}
            javaScriptEnabled
            domStorageEnabled
            style={styles.web}
          />
        ) : null}
        {!shown && !trouble && WebView ? (
          <View style={styles.wait} accessible accessibilityLabel={`Opening ${title}`}>
            <Skeleton lines={6} />
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** The `?room=` pages of a kept bedroom. */
export function RoomAppPage({ title, path }: { title: string; path: 'send' | 'quotation' }) {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const query = typeof id === 'string' && id ? encodeURIComponent(id) : '';
  return (
    <AppPage
      title={title}
      page={`/studio/room/${path}?room=${query}`}
      here={`/room/${path}?id=${query}`}
    />
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: color.bgPage },
  web: { flex: 1, backgroundColor: color.bgPage },
  said: { padding: space[16], gap: space[16] },
  wait: { ...StyleSheet.absoluteFill, top: space[64], padding: space[16], zIndex: -1 },
});
