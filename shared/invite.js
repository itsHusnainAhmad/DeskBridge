// One text that carries both the ID and the password, so it can be pasted as a whole.
// Android has the same rules in Invite.java.
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.Invite = make();
})(typeof self !== 'undefined' ? self : this, () => ({
  make: (id, password) => `DeskBridge\nID: ${id.replace(/(...)(?=.)/g, '$1 ')}\nPassword: ${password}`,
  parse(text) {
    const id = /\bID\s*[:=]?\s*([1-9]\d{2}[ -]?\d{3}[ -]?\d{3})(?!\d)/i.exec(text), pw = /\bpassword\s*[:=]?\s*(\S{8,})/i.exec(text);
    if (id && pw) return { id: id[1].replace(/\D/g, ''), password: pw[1] };
    const bare = /^\s*([1-9]\d{2}[ -]?\d{3}[ -]?\d{3})\s+([a-z2-9]{8})\s*$/.exec(text);
    return bare && { id: bare[1].replace(/\D/g, ''), password: bare[2] };
  },
}));
