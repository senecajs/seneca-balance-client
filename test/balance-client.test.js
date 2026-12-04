/* MIT License. Copyright (c) 2017-2026, Richard Rodger and other contributors. */
'use strict'

const { describe, it: node_it } = require('node:test')
const Assert = require('node:assert/strict')

const Seneca = require('seneca')

const tmx = parseInt(process.env.TIMEOUT_MULTIPLIER || 1, 10)
const it = make_it()

const BalanceClient = require('..')

// The services listen on fixed ports from 24440 to 24711. These are below
// 32768, outside the ephemeral port ranges (Linux 32768 to 60999, macOS and
// Windows 49152 to 65535), so an outgoing connection of this or another
// process cannot hold one of them when a service starts to listen. The
// ports used before (44440 to 47101) were inside the Linux range, and
// listening on 47100 sometimes failed with EADDRINUSE. No other Seneca
// repository uses these ports in its tests.

describe('#balance-client', function() {
  it('nextgen-ordering', function(fin) {
    var s0, c0, s1, s2, c1

    s0 = Seneca({ tag: 's0' })
      .test(fin)
      .use('@seneca/transport')
      .add('a:1', function a1(msg, reply) {
        reply({ x: 'a' })
      })
      .add('a:1,b:1', function a1b1(msg, reply) {
        reply({ x: 'ab' })
      })
      .add('c:1', function c1(msg, reply) {
        reply({ x: 'c' })
      })
      .add('c:1,d:1', function c1d1(msg, reply) {
        reply({ x: 'cd' })
      })
      .listen(24470)

    c0 = Seneca({ tag: 'c0' })
      .test(fin)
      .use('@seneca/transport')
      .use(BalanceClient)
      .client({ type: 'balance', pin: 'a:1' })
      .client({ port: 24470, pin: 'a:1' })
      .client({ type: 'balance', pin: 'a:1,b:1' })
      .client({ port: 24470, pin: 'a:1,b:1' })
      .client({ type: 'balance', pin: 'c:1,d:1' })
      .client({ port: 24470, pin: 'c:1,d:1' })
      .client({ type: 'balance', pin: 'c:1' })
      .client({ port: 24470, pin: 'c:1' })

    s1 = Seneca({ tag: 's1' })
      .test(fin)
      .use('@seneca/transport')
      .listen(24700)
      .add('a:1', function a1(msg, reply) {
        reply({ a: 1 })
      })

    s2 = Seneca({ tag: 's2' })
      .test(fin)
      .use('@seneca/transport')
      .listen(24701)
      .add('a:1,b:1', function a1b1(msg, reply) {
        reply({ a: 1, b: 1 })
      })

    c1 = Seneca({ tag: 'c1' })
      .test(fin)
      .use('@seneca/transport')
      .use(BalanceClient)
      .client({ type: 'balance', pin: 'a:1' })
      .client({ port: 24700, pin: 'a:1' })
      .client({ type: 'balance', pin: 'a:1,b:1' })
      .client({ port: 24701, pin: 'a:1,b:1' })

    s0.ready(
      c0.ready.bind(c0, function() {
        var i = 0

        this.act('a:1', function(ignore, out) {
          Assert.deepStrictEqual(out, { x: 'a' })
          i++
        })
          .act('c:1', function(ignore, out) {
            Assert.deepStrictEqual(out, { x: 'c' })
            i++
          })
          .act('a:1,b:1', function(ignore, out) {
            Assert.deepStrictEqual(out, { x: 'ab' })
            i++
          })
          .act('c:1,d:1', function(ignore, out) {
            Assert.deepStrictEqual(out, { x: 'cd' })
            i++
          })
          .ready(function() {
            Assert.strictEqual(i, 4)

            close(s1s2c0, 55, s0, c0)
          })
      })
    )

    function s1s2c0() {
      s1.ready(
        s2.ready.bind(
          s2,
          c1.ready.bind(c1, function() {
            var i = 0
            this.act('a:1', function(ignore, out) {
              Assert.deepStrictEqual(out, { a: 1 })
              i++
            })
              .act('a:1,b:1', function(ignore, out) {
                Assert.deepStrictEqual(out, { a: 1, b: 1 })
                i++
              })
              .ready(function() {
                Assert.strictEqual(i, 2)

                close(fin, 55, s1, s2, c1)
              })
          })
        )
      )
    }
  })

  it('nextgen-basic-consume', function(fin) {
    var s0, c0

    s0 = Seneca({ tag: 's0' })
      .test(fin)
      .use('@seneca/transport')
      .add('a:1', function(msg, reply) {
        reply({ x: 1 + msg.x })
      })
      .add('a:2', function(msg, reply) {
        reply([msg.x, msg.y])
      })
      .listen(24460)

    c0 = Seneca({ tag: 'c0' })
      .test(fin)
      .use('@seneca/transport')
      .use(BalanceClient)
      .client({ type: 'balance', pin: 'a:*', model: 'consume' })
      .client({ port: 24460, pin: 'a:*' })

    s0.ready(
      c0.ready.bind(c0, function() {
        c0.act('a:1,x:2', function(ignore, out) {
          Assert.strictEqual(out.x, 3)

          c0.act('a:2,x:4,y:5', function(ignore, out) {
            Assert.deepStrictEqual(out, [4, 5])

            close(fin, 55, s0, c0)
          })
        })
      })
    )
  })

  it('nextgen-multi-model', function(fin) {
    var s0,
      s1,
      c0,
      tmp = { s0: 0, s1: 0 }

    s0 = Seneca({ id$: 's0' })
      .test(fin)
      .use('@seneca/transport')
      .add('a:1', function a1(msg, reply) {
        reply({ x: 1 + msg.x })
      })
      .add('a:2', function a2s0(msg, reply) {
        tmp.s0++
        reply()
      })
      .listen(24570)

    s1 = Seneca({ id$: 's1' })
      .test(fin)
      .use('@seneca/transport')
      .add('a:2', function a2s1(msg, reply) {
        tmp.s1++
        reply()
      })
      .listen(24571)

    c0 = Seneca({ id$: 'c0' })
      .test(fin)
      .use('@seneca/transport')
      .use(BalanceClient)
      .client({ type: 'balance', pin: 'a:1', model: 'consume' })
      .client({ port: 24570, pin: 'a:1' })
      .client({ type: 'balance', pin: 'a:2', model: 'observe' })
      .client({ port: 24570, pin: 'a:2' })
      .client({ port: 24571, pin: 'a:2' })

    s0.ready(
      s1.ready.bind(
        s1,
        c0.ready.bind(c0, function() {
          c0.gate()
            .act('a:1,x:2', function(ignore, out) {
              Assert.strictEqual(out.x, 3)
            })
            .act('a:2')
            .act('a:2')
            .ready(function() {
              Assert.strictEqual(tmp.s0, 2)
              Assert.strictEqual(tmp.s1, 2)

              close(fin, 55, s0, s1, c0)
            })
        })
      )
    )
  })

  it('happy', function(fin) {
    var s0 = Seneca({ tag: 's0' })
      .test(fin)
      .use('@seneca/transport')
      .listen(24440)
      .add('a:1', function(msg, reply) {
        reply({ x: 0 })
      })

    var s1 = Seneca({ tag: 's1' })
      .test(fin)
      .use('@seneca/transport')
      .listen(24441)
      .add('a:1', function(msg, reply) {
        reply({ x: 1 })
      })

    var c0 = Seneca()
      .test(fin)
      .use('@seneca/transport')
      .use(BalanceClient)
      .client({ type: 'balance', pin: 'a:1' })
      .client({ port: 24440, pin: 'a:1' })
      .client({ port: 24441, pin: 'a:1' })

    s0.ready(
      s1.ready.bind(s1, function() {
        c0.gate()
          .act('a:1', function(e, o) {
            Assert.strictEqual(o.x, 0)
          })
          .act('a:1', function(e, o) {
            Assert.strictEqual(o.x, 1)
          })
          .act('a:1', function(e, o) {
            Assert.strictEqual(o.x, 0)

            close(fin, 55, s0, s1, c0)
          })
      })
    )
  })

  it('readme', { timeout: 3333 }, function(fin) {
    function make_server(tag, port, fin) {
      return Seneca({ id$: tag })
        .test(fin)
        .use('@seneca/transport')
        .listen({
          port: function() {
            return port
          }
        })
        .add('a:1', function(msg, done) {
          done({ a: 1, p: port })
        })
    }

    var s0 = make_server('s0', '24710', fin)
    var s1 = make_server('s1', '24711', fin)

    s0.ready(
      s1.ready.bind(s1, function() {
        var c0 = Seneca({ id$: 'c0' })
          .test(fin)
          .use('@seneca/transport')
          .use(BalanceClient, {
            debug: { client_updates: true }
          })
          .client({ type: 'balance' })
          .client({ port: 24710 })
          .client({ port: 24711 })
          .ready(function() {
            this.gate()
              .act(
                { role: 'transport', type: 'balance', get: 'target-map' },
                function(err, out) {
                  Assert.strictEqual(out[''][''].targets.length, 2)
                }
              )
              .act('a:1', function(e, o) {
                Assert.strictEqual(o.p, '24710')
              })
              .act('a:1', function(e, o) {
                Assert.strictEqual(o.p, '24711')
              })
              .act('a:1', function(e, o) {
                Assert.strictEqual(o.p, '24710')
              })
              .act('a:1', function(e, o) {
                Assert.strictEqual(o.p, '24711')

                // Close the client before the services.
                close(fin, 55, c0, s0, s1)
              })
          })
      })
    )
  })

  it('add-remove', function(fin) {
    var s0 = Seneca()
      .test(fin)
      .use('@seneca/transport')
      .listen(24480)
      .add('a:1', function(msg, reply) {
        reply({ x: 0 })
      })

    var s1 = Seneca()
      .test(fin)
      .use('@seneca/transport')
      .listen(24481)
      .add('a:1', function(msg, reply) {
        reply({ x: 1 })
      })

    var c0 = Seneca()
      .test(fin)
      .use('@seneca/transport')
      .use(BalanceClient)
      .client({ type: 'balance', pin: 'a:1' })

    s0.ready(function() {
      s1.ready(function() {
        c0.act(
          'role:transport,type:balance,add:client',
          { config: { port: 24480, pin: 'a:1' } },
          function() {
            c0.act('a:1', function(e, o) {
              Assert.strictEqual(o.x, 0)

              c0.act(
                'role:transport,type:balance,add:client',
                { config: { port: 24481, pin: 'a:1' } },
                function() {
                  c0.act('a:1', function(e, o) {
                    Assert.strictEqual(o.x, 0)

                    c0.act('a:1', function(e, o) {
                      Assert.strictEqual(o.x, 1)

                      c0.act(
                        'role:transport,type:balance,remove:client',
                        { config: { port: 24481, pin: 'a:1' } },
                        function() {
                          c0.act('a:1', function(e, o) {
                            Assert.strictEqual(o.x, 0)

                            c0.act('a:1', function(e, o) {
                              Assert.strictEqual(o.x, 0)

                              close(fin, 55, s0, s1, c0)
                            })
                          })
                        }
                      )
                    })
                  })
                }
              )
            })
          }
        )
      })
    })
  })

  it("doesn't remove when no match is found", function(fin) {
    var s0 = Seneca()
      .test(fin)
      .use('@seneca/transport')
      .listen(24490)
      .add('a:1', function(msg, reply) {
        reply({ x: 0 })
      })
      .ready(function() {
        var s1 = Seneca()
          .test(fin)
          .use('@seneca/transport')
          .listen(24491)
          .add('a:1', function(msg, reply) {
            reply({ x: 1 })
          })
          .ready(function() {
            var c0 = Seneca()
              .test(fin)
              .use('@seneca/transport')
              .use(BalanceClient)
              .client({ type: 'balance', pin: 'a:1' })
              .act(
                'role:transport,type:balance,add:client',
                { config: { port: 24490, pin: 'a:1' } },
                function() {
                  c0.act('a:1', function(e, o) {
                    Assert.strictEqual(o.x, 0)

                    c0.act(
                      'role:transport,type:balance,add:client',
                      { config: { port: 24491, pin: 'a:1' } },
                      function() {
                        c0.act('a:1', function(e, o) {
                          Assert.strictEqual(o.x, 0)

                          c0.act('a:1', function(e, o) {
                            Assert.strictEqual(o.x, 1)

                            c0.act(
                              'role:transport,type:balance,remove:client',
                              { config: { port: 24490, pin: 'a:5' } },
                              function() {
                                c0.act('a:1', function(e, o) {
                                  Assert.strictEqual(o.x, 0)

                                  c0.act('a:1', function(e, o) {
                                    Assert.strictEqual(o.x, 1)

                                    close(fin, 55, s0, s1, c0)
                                  })
                                })
                              }
                            )
                          })
                        })
                      }
                    )
                  })
                }
              )
          })
      })
  })

  it('uses a custom id when adding and removing clients', function(fin) {
    var s0 = Seneca()
      .test(fin)
      .use('@seneca/transport')
      .listen(24500)
      .add('a:1', function(msg, reply) {
        reply({ x: 0 })
      })
      .ready(function() {
        var s1 = Seneca()
          .test(fin)
          .use('@seneca/transport')
          .listen(24501)
          .add('a:1', function(msg, reply) {
            reply({ x: 1 })
          })
          .ready(function() {
            var c0 = Seneca()
              .test(fin)
              .use('@seneca/transport')
              .use(BalanceClient)
              .client({ type: 'balance', pin: 'a:1' })
              .act(
                'role:transport,type:balance,add:client',
                { config: { port: 24500, pin: 'a:1', id: 'foo' } },
                function() {
                  c0.act('a:1', function(e, o) {
                    Assert.strictEqual(o.x, 0)

                    c0.act(
                      'role:transport,type:balance,add:client',
                      { config: { port: 24501, pin: 'a:1', id: 'bar' } },
                      function() {
                        c0.act('a:1', function(e, o) {
                          Assert.strictEqual(o.x, 0)

                          c0.act('a:1', function(e, o) {
                            Assert.strictEqual(o.x, 1)

                            c0.act(
                              'role:transport,type:balance,remove:client',
                              { config: { id: 'bar', pin: 'a:1' } },
                              function() {
                                c0.act('a:1', function(e, o) {
                                  Assert.strictEqual(o.x, 0)

                                  c0.act('a:1', function(e, o) {
                                    Assert.strictEqual(o.x, 0)

                                    close(fin, 55, s0, s1, c0)
                                  })
                                })
                              }
                            )
                          })
                        })
                      }
                    )
                  })
                }
              )
          })
      })
  })

  it('no-target-error', function(fin) {
    var c0 = Seneca()
      .quiet()
      .use(BalanceClient)
      .client({ type: 'balance', pin: 'a:1' })
      .act('a:1', function(e) {
        Assert.ok(e)
        Assert.strictEqual(e.code, 'no-target')
        close(fin, 55, c0)
      })
  })

  it('no-current-target-error', function(fin) {
    var c0 = Seneca({ log: 'silent' })
      .use('@seneca/transport')
      .use(BalanceClient)
      .client({ type: 'balance', pin: 'a:1' })
      .client({ pin: 'a:1', port: 55555 })
      .ready(function() {
        this.act(
          'role:transport,type:balance,remove:client',
          { config: { pin: 'a:1', port: 55555 } },
          function(e) {
            Assert.ok(!e)
            this.act('a:1', function(e) {
              Assert.ok(e)
              Assert.strictEqual(e.code, 'no-current-target')
              close(fin, 55, c0)
            })
          }
        )
      })
  })

  it('supports model option', function(fin) {
    var s0 = Seneca()
      .test(fin)
      .use('@seneca/transport')
      .listen(24510)
      .add('a:1', function(msg, reply) {
        reply({ x: 0 })
      })
      .ready(function() {
        var s1 = Seneca()
          .test(fin)
          .use('@seneca/transport')
          .listen(24511)
          .add('a:1', function(msg, reply) {
            reply({ x: 1 })
          })
          .ready(function() {
            var c0 = Seneca()
              .test(fin)
              .use('@seneca/transport')
              .use(BalanceClient, { model: 'consume' })
              .client({ type: 'balance', pin: 'a:1' })
              .client({ port: 24510, pin: 'a:1' })
              .client({ port: 24511, pin: 'a:1' })
              .act('a:1', function(e, o) {
                Assert.strictEqual(o.x, 0)

                c0.act('a:1', function(e, o) {
                  Assert.strictEqual(o.x, 1)

                  c0.act('a:1', function(e, o) {
                    Assert.strictEqual(o.x, 0)

                    close(fin, 55, s0, s1, c0)
                  })
                })
              })
          })
      })
  })

  it('supports observe model option', function(fin) {
    var t = {}
    var s0
    var s1
    var c0

    s0 = Seneca()
      .test(fin)
      .use('@seneca/transport')
      .listen(24520)
      .add('a:1', function(m, d) {
        t.x = 1
        d()
        check()
      })

    s1 = Seneca()
      .test(fin)
      .use('@seneca/transport')
      .listen(24521)
      .add('a:1', function(m, d) {
        t.y = 1
        d()
        check()
      })

    c0 = Seneca({ tag: 'c0', log: 'silent' })
      .error(fin)
      .use('@seneca/transport')
      .use(BalanceClient)
      .client({ type: 'balance', pin: 'a:1', model: 'observe' })
      .client({ port: 24520, pin: 'a:1' })
      .client({ port: 24521, pin: 'a:1' })

    s0.ready(function() {
      s1.ready(function() {
        c0.ready(function() {
          c0.act('a:1,z:1')
        })
      })
    })

    function check() {
      if (1 === t.x && 1 === t.y) {
        close(fin, 55, s0, s1, c0)
      }
    }
  })

  it('multiple-client-calls', function(fin) {
    var s0 = Seneca()
      .test(fin)
      .use('@seneca/transport')
      .listen(24530)
      .listen(24540)
      .add('a:1', function(msg, reply) {
        reply({ x: 0 })
      })
      .add('b:1', function(msg, reply) {
        reply({ y: 0 })
      })
      .ready(function() {
        var s1 = Seneca()
          .test(fin)
          .use('@seneca/transport')
          .listen(24531)
          .listen(24541)
          .add('a:1', function(msg, reply) {
            reply({ x: 1 })
          })
          .add('b:1', function(msg, reply) {
            reply({ y: 1 })
          })
          .ready(function() {
            var c0 = Seneca()
              .test(fin)
              .use('@seneca/transport')
              .use(BalanceClient)
              .client({ type: 'balance', pin: 'a:1' })
              .client({ port: 24530, pin: 'a:1' })
              .client({ port: 24531, pin: 'a:1' })
              .client({ type: 'balance', pin: 'b:1' })
              .client({ port: 24540, pin: 'b:1' })
              .client({ port: 24541, pin: 'b:1' })
              .act('a:1', function(e, o) {
                Assert.strictEqual(0, o.x)

                c0.act('a:1', function(e, o) {
                  Assert.strictEqual(1, o.x)

                  c0.act('a:1', function(e, o) {
                    Assert.strictEqual(0, o.x)

                    c0.act('b:1', function(e, o) {
                      Assert.strictEqual(0, o.y)

                      c0.act('b:1', function(e, o) {
                        Assert.strictEqual(1, o.y)

                        c0.act('b:1', function(e, o) {
                          Assert.strictEqual(0, o.y)

                          close(fin, 55, s0, s1, c0)
                        })
                      })
                    })
                  })
                })
              })
          })
      })
  })

  it('fire-and-forget', function(fin) {
    var t = {}
    var s0, s1, c0

    s0 = Seneca({ tag: 's0', log: 'silent' })
      .error(fin)
      .use('@seneca/transport')
      .listen(24550)
      .add('a:1', function(m, d) {
        t.x = 1
        d()
      })

    s1 = Seneca({ tag: 's1', log: 'silent' })
      .error(fin)
      .use('@seneca/transport')
      .listen(24551)
      .add('a:1', function(m, d) {
        t.y = 1
        d()
      })

    c0 = Seneca({ tag: 'c0', log: 'silent' })
      .error(fin)
      .use('@seneca/transport')
      .use(BalanceClient)
      .client({ type: 'balance', pin: 'a:1', model: 'observe' })
      .client({ port: 24550, pin: 'a:1' })
      .client({ port: 24551, pin: 'a:1' })

    s0.ready(
      s1.ready.bind(
        s1,
        c0.ready.bind(c0, function() {
          c0.act('a:1')

          setTimeout(function() {
            Assert.strictEqual(t.x, 1)
            Assert.strictEqual(t.y, 1)

            close(fin, 55, s0, s1, c0)
          }, 111)
        })
      )
    )
  })

  it('multiple-clients', function(fin) {
    var t = { x: 0, y: 0 }
    var s0, s1, c0, c1, c2

    s0 = Seneca({ tag: 's0', log: 'silent' })
      .error(fin)
      .use('@seneca/transport')
      .listen(24560)
      .add('a:1', function(m, d) {
        t.x++
        d(null, { x: t.x })
      })

    s1 = Seneca({ tag: 's1', log: 'silent' })
      .error(fin)
      .use('@seneca/transport')
      .listen(24561)
      .add('a:1', function(m, d) {
        t.y++
        d(null, { y: t.y })
      })

    c0 = Seneca({ tag: 'c0', log: 'silent' })
      .error(fin)
      .use('@seneca/transport')
      .use(BalanceClient)
      .client({ type: 'balance', pin: 'a:1' })
      .client({ port: 24560, pin: 'a:1' })
      .client({ port: 24561, pin: 'a:1' })

    c1 = Seneca({ tag: 'c1', log: 'silent' })
      .error(fin)
      .use('@seneca/transport')
      .use(BalanceClient)
      .client({ type: 'balance', pin: 'a:1' })
      .client({ port: 24560, pin: 'a:1' })
      .client({ port: 24561, pin: 'a:1' })

    c2 = Seneca({ tag: 'c2', log: 'silent' })
      .error(fin)
      .use('@seneca/transport')
      .use(BalanceClient)
      .client({ type: 'balance', pin: 'a:1' })
      .client({ port: 24560, pin: 'a:1' })
      .client({ port: 24561, pin: 'a:1' })

    s0.ready(
      s1.ready.bind(
        s1,
        c0.ready.bind(
          c0,
          c1.ready.bind(
            c1,
            c2.ready.bind(c2, setTimeout.bind(null, do_maps, 111))
          )
        )
      )
    )

    function do_maps() {
      c0.act('role:transport,type:balance,get:target-map,pg:"a:1"', function(
        err,
        c0map
      ) {
        if (err) return fin(err)

        c1.act('role:transport,type:balance,get:target-map,pg:"a:1"', function(
          err,
          c1map
        ) {
          if (err) return fin(err)

          c2.act(
            'role:transport,type:balance,get:target-map,pg:"a:1"',
            function(err, c2map) {
              if (err) return fin(err)

              Assert.strictEqual(c0map['a:1'].targets.length, 2)
              Assert.strictEqual(c1map['a:1'].targets.length, 2)
              Assert.strictEqual(c2map['a:1'].targets.length, 2)

              do_test()
            }
          )
        })
      })
    }

    function do_test() {
      c0.act('a:1', function(e, o) {
        Assert.strictEqual(o.x, 1)
        Assert.strictEqual(t.x, 1)
        Assert.strictEqual(t.y, 0)

        c0.act('a:1', function(e, o) {
          Assert.strictEqual(o.y, 1)
          Assert.strictEqual(t.x, 1)
          Assert.strictEqual(t.y, 1)

          close(fin, 55, s0, s1, c0, c1, c2)
        })
      })
    }
  })
})

// Close each instance in turn, then wait a little before finishing.
function close() {
  var fin = arguments[0]
  var delay = arguments[1]
  var instances = Array.prototype.slice.call(arguments, 2)

  close_instance(0)
  function close_instance(index) {
    if (instances.length <= index) {
      setTimeout(fin, delay * tmx)
    } else {
      instances[index].close(function(err) {
        if (err) return fin(err)
        close_instance(index + 1)
      })
    }
  }
}

// Adapts the `function (fin)` test signature (call fin() when done, fin(err)
// on failure) to the node:test runner. node:test has no default per-test
// timeout; lab used 2 seconds.
function make_it() {
  var default_timeout = 11111 * tmx

  return function it(name, opts, func) {
    if ('function' === typeof opts) {
      func = opts
      opts = {}
    }

    var options = Object.assign({ timeout: default_timeout }, opts)

    node_it(name, options, function(t, fin) {
      func(fin)
    })
  }
}
