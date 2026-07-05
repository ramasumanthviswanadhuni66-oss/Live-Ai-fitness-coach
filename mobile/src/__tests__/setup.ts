import React from 'react';
import { vi } from 'vitest';

(globalThis as any).__DEV__ = true;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// Mock React Native
vi.mock('react-native', () => {
  const RealReact = require('react');
  
  const mockComponent = (name: string) => {
    return (props: any) => {
      const { children, style, onPress, onChangeText, value, placeholder, ...rest } = props;
      
      // Map to standard HTML tags to play nicely with jsdom and RTL queries
      const htmlProps: any = {
        style,
        onClick: onPress,
        value,
        placeholder,
        'data-testid': name.toLowerCase(),
        ...rest
      };
      
      if (name === 'TextInput') {
        htmlProps.onChange = (e: any) => onChangeText?.(e.target.value);
        return RealReact.createElement('input', htmlProps);
      }
      
      return RealReact.createElement('div', htmlProps, children);
    };
  };

  const StatusBar = (props: any) => RealReact.createElement('span', { 'data-testid': 'rn-statusbar', ...props });
  StatusBar.setBarStyle = vi.fn();

  return {
    View: mockComponent('View'),
    Text: mockComponent('Text'),
    TextInput: mockComponent('TextInput'),
    ScrollView: mockComponent('ScrollView'),
    Pressable: mockComponent('Pressable'),
    StyleSheet: {
      create: (styles: any) => styles,
    },
    Animated: {
      Value: class {
        constructor() {}
        setValue() {}
        interpolate() { return '0px'; }
      },
      timing: () => ({ start: (cb: any) => cb?.() }),
      spring: () => ({ start: (cb: any) => cb?.() }),
      sequence: () => ({ start: (cb: any) => cb?.() }),
      parallel: () => ({ start: (cb: any) => cb?.() }),
      loop: () => ({ start: (cb: any) => cb?.() }),
      View: mockComponent('View'),
    },
    Easing: {
      linear: (t: number) => t,
      out: () => (t: number) => t,
      inOut: () => (t: number) => t,
    },
    Alert: {
      alert: vi.fn(),
    },
    StatusBar,
    Platform: {
      OS: 'ios',
      select: (values: any) => values.ios ?? values.default
    },
    TurboModuleRegistry: {
      get: vi.fn(),
      getEnforcing: vi.fn(() => ({}))
    },
    NativeModules: {},
    NativeEventEmitter: class {
      addListener() {
        return { remove: vi.fn() };
      }
      removeAllListeners() {}
    }
  };
});

// Mock VisionCamera
vi.mock('react-native-vision-camera', () => {
  const RealReact = require('react');
  return {
    Camera: (props: any) => RealReact.createElement('div', { 'data-testid': 'visioncamera', ...props }, props.children),
    useCameraDevice: () => ({ id: 'front-camera', position: 'front' }),
    useCameraPermission: () => ({
      status: 'authorized',
      hasPermission: true,
      canRequestPermission: true,
      requestPermission: vi.fn(() => Promise.resolve(true))
    }),
    usePreviewOutput: () => ({ id: 'preview-output' })
  };
});

// Mock Expo StatusBar
vi.mock('expo-status-bar', () => {
  const RealReact = require('react');
  return {
    StatusBar: () => RealReact.createElement('span', { 'data-testid': 'statusbar' })
  };
});

vi.mock('expo-speech', () => ({
  speak: vi.fn(),
  stop: vi.fn(() => Promise.resolve())
}));

vi.mock('expo-constants', () => ({
  default: {
    appOwnership: 'standalone'
  }
}));

vi.mock('react-native-url-polyfill/auto', () => ({}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(() => Promise.resolve(null)),
    setItem: vi.fn(() => Promise.resolve()),
    removeItem: vi.fn(() => Promise.resolve())
  }
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    auth: {
      getSession: vi.fn(() => Promise.resolve({ data: { session: null }, error: null })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signUp: vi.fn(() => Promise.resolve({ data: { user: { id: 'test-user' }, session: null }, error: null })),
      signInWithPassword: vi.fn(() => Promise.resolve({ data: { user: { id: 'test-user' }, session: { user: { id: 'test-user' } } }, error: null })),
      signOut: vi.fn(() => Promise.resolve({ error: null }))
    },
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn(() => Promise.resolve({ data: null, error: null })),
      single: vi.fn(() => Promise.resolve({ data: null, error: null })),
      upsert: vi.fn().mockReturnThis(),
      insert: vi.fn().mockReturnThis()
    })),
    functions: {
      invoke: vi.fn(() => Promise.resolve({ data: {}, error: null }))
    }
  }))
}));
