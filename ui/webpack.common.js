// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

const MonacoWebpackPlugin = require('monaco-editor-webpack-plugin');
const path = require('path');
const CopyWebpackPlugin = require('copy-webpack-plugin');
const { DefinePlugin } = require('webpack');
const { readdirSync } = require('fs');

const icons = path.dirname(
  require.resolve('@yutengjing/vscode-icons/assets/manifest.json')
);
const fileIcons = path.join(icons, 'icons');
const lightIcons = readdirSync(fileIcons).filter((name) =>
  name.startsWith('file_type_light_')
);

module.exports = {
  entry: './src/index.tsx',
  module: {
    rules: [
      {
        test: /\.css$/,
        use: ['style-loader', 'css-loader', 'postcss-loader'],
      },
      {
        test: /\.(png|jpg|gif)$/i,
        use: [
          {
            loader: 'url-loader',
            options: {
              encoding: 'base64',
            },
          },
        ],
      },
      {
        test: /\.ico$/i,
        type: 'asset/resource',
        generator: {
          filename: '[name][ext]',
        },
      },
      {
        test: /\.ttf$/,
        type: 'asset/resource',
      },
      {
        test: /\.woff2$/,
        type: 'asset/resource',
        generator: {
          filename: '[name].[contenthash:16][ext]',
        },
      },
    ],
  },
  plugins: [
    // Keep the output flat for make cp-assets. SVGs are fetched only when displayed.
    new DefinePlugin({ __LIGHT_FILE_ICONS__: JSON.stringify(lightIcons) }),
    new CopyWebpackPlugin({
      patterns: [
        { context: fileIcons, from: 'file_type_*.svg', to: '[name][ext]' },
        {
          context: path.dirname(icons),
          from: 'LICENSE',
          to: 'vscode-icons-LICENSE.txt',
        },
        {
          context: path.dirname(icons),
          from: 'LICENSE-ICONS',
          to: 'vscode-icons-LICENSE-ICONS.txt',
          transform: (license) =>
            'Unmodified SVG icons by the vscode-icons contributors (CC BY-SA 4.0)\n' +
            'https://github.com/vscode-icons/vscode-icons\n\n' +
            license,
        },
      ],
    }),
    new MonacoWebpackPlugin({
      filename: '[name].[contenthash:16].worker.js',
      languages: ['yaml', 'json'],
      features: ['find'],
      customLanguages: [
        {
          label: 'yaml',
          entry: 'monaco-yaml',
          worker: {
            id: 'monaco-yaml/yamlWorker',
            entry: 'monaco-yaml/yaml.worker',
          },
        },
      ],
    }),
  ],
  resolve: {
    extensions: ['.tsx', '.ts', '.js', '.d.ts'],
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
};
