// Vývojový server: celé CRM z @arnoldcss/sdk a toto rozšíření ze src/ (HMR). Spouští ho ./dev up.
import { extensionDevConfig } from '@arnoldcss/sdk/vite'

export default extensionDevConfig({ dir: import.meta.dirname })
