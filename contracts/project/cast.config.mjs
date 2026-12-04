export default {
  roles: ['roles/*.ts'],
  check: {
    ignoreToolNames: [{ name: 'look_up', role: 'answerer', reason: 'the host lends it to every agent' }],
  },
};
