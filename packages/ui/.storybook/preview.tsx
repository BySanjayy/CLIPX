import type { Preview } from '@storybook/react-vite';
import '../src/storybook.css';

/** Every story renders in both token themes (D-007; dark values provisional). */
const preview: Preview = {
  globalTypes: {
    theme: {
      description: 'Design token theme',
      toolbar: {
        title: 'Theme',
        items: [
          { value: 'light', title: 'Light' },
          { value: 'dark', title: 'Dark (provisional)' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: 'light' },
  decorators: [
    (Story, ctx) => (
      <div data-theme={ctx.globals.theme as string} style={{ padding: 24, minHeight: '100vh' }}>
        <Story />
      </div>
    ),
  ],
  parameters: { layout: 'fullscreen', controls: { expanded: true } },
};

export default preview;
