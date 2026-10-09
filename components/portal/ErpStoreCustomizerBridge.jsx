import '@fontsource/inter/300.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '../../portal-ui/index.css';

import { StoreCustomizer } from '../../portal-ui/pages/StoreCustomizer.tsx';
import { ToastProvider } from '../../portal-ui/components/Toast.tsx';

export default function StoreCustomizerBridge() {
  return <ToastProvider><StoreCustomizer /></ToastProvider>;
}
