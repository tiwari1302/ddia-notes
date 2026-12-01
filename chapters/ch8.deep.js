// Chapter 8 deep dive, part 1 (hook + partial failure, networks, timeouts, clocks, timestamps).
// Part 2 lives in ch8.deep2.js. Authoring guide: docs/AUTHORING.md
DDIA.registerDeepDive("ch8", {
  hook: `<p><a href="#/ch5/learn/node-outages">Chapter 5</a> opened with GitHub's outage on October 21, 2018. A <strong>43-second</strong> network cut separated its East Coast network hub from its primary East Coast data center. Automatic failover promoted database primaries on the West Coast. Service stayed degraded for 24 hours and 11 minutes while GitHub restored and reconciled two sets of writes that had diverged. That chapter followed the data. This one follows the servers.</p>
<p>Now sit inside one of those servers during the 43 seconds. Nothing arrives. Is the other side dead, slow, frozen, or cut off? You can't tell. The automation has to decide anyway, and it might get it wrong.</p>
<p>A node can't count on its network, its clock, its own process running without pauses, or other nodes telling the truth. A few tools help us build correct systems anyway. We can choose timeouts carefully, ask a majority of nodes, and use fencing tokens to block outdated requests. We also need explicit system models: rules about what can go wrong and what we can still count on.</p>`,
  sections: [
    // ------------------------------------------------------------------ 1
    {
      id: "partial-failure",
      title: "Partial failure: the problem one computer never had",
      kicker: "Motivation",
      concepts: ["partial-failure", "gray-failure"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>When several computers work together, one can break while the others carry on, and silence doesn't tell you which one broke. Write your software so it can keep doing useful work even when some parts stop answering.</p>` },
        {
          type: "problem",
          html: `<p>A program on one computer lives in a forgiving world. A function call returns a result or raises an error. It never ends in an unknown state. If a memory error can't be corrected or a hardware bus fails, the machine is built to stop. It halts with a kernel panic or a blue screen rather than keep running and hand back a wrong answer. So you can treat the computer as either <em>working</em> or <em>dead</em>.</p>
<p>Spread the same program across a few hundred machines and that picture breaks. Most machines are fine. One is rebooting, another has a disk that takes two seconds to answer instead of two milliseconds, and a switch quietly drops some of its packets.</p>
<p>It's tempting to write remote calls like local function calls and assume they'll rarely fail. Then a missing reply hangs the program forever, a retry charges a customer twice, and the first network hiccup corrupts state.</p>`,
        },
        {
          type: "idea",
          html: `<p>In a distributed system, some parts fail while others work, and you can't predict which parts will fail or when. That's what <strong>partial</strong> and <strong>nondeterministic</strong> mean here. So you build reliability in software, out of unreliable parts, by assuming from the start that anything that can go wrong will.</p>`,
        },
        {
          type: "text",
          html: `<p>Single machines behave this way by <strong>design</strong>. The hardware inside one box is far from perfect. When it goes wrong, designers would rather have the machine crash than give an answer that's subtly wrong.</p>
<p>That choice turns each hardware fault into a <em>total</em> failure, and total failures are easy to reason about. The program either ran or it didn't, and the same operation on the same input gives the same result. That's where much of our confidence in single-node programming comes from.</p>
<p>A distributed system has no such luxury. Under <strong>partial failure</strong>, the same request might succeed now and fail a moment later. Worse, it can end with an outcome nobody knows, because the message that would have reported the result never arrived. Often you can't find out later whether it worked. That uncertainty, more than any single fault, makes distributed systems hard.</p>`,
        },
        {
          type: "diagram",
          title: "One machine vs. many",
          svg: `<svg viewBox="0 0 420 250" style="max-width: 560px; margin: 0 auto" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Left: a single server that is either working or crashed. Right: a client linked to five nodes, two OK, one crashed, one slow and one unreachable, with question marks on the uncertain links">
  <text x="10" y="20" font-size="13" font-weight="700">One computer</text>
  <rect x="15" y="38" width="110" height="44" rx="8" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
  <text x="70" y="65" font-size="13" font-weight="600" text-anchor="middle">Server</text>
  <line x1="70" y1="82" x2="70" y2="102" style="stroke: var(--viz-muted)"/>
  <rect x="30" y="102" width="80" height="26" rx="13" style="fill: var(--viz-ok-soft); stroke: var(--viz-ok)"/>
  <text x="70" y="119" font-size="12" text-anchor="middle">works</text>
  <text x="70" y="146" font-size="12" text-anchor="middle" style="fill: var(--viz-muted)">or</text>
  <rect x="30" y="154" width="80" height="26" rx="13" style="fill: var(--viz-bad-soft); stroke: var(--viz-bad)"/>
  <text x="70" y="171" font-size="12" text-anchor="middle">crashed</text>
  <text x="70" y="204" font-size="12" text-anchor="middle" style="fill: var(--viz-muted)">Deterministic:</text>
  <text x="70" y="219" font-size="12" text-anchor="middle" style="fill: var(--viz-muted)">it either runs</text>
  <text x="70" y="234" font-size="12" text-anchor="middle" style="fill: var(--viz-muted)">or it doesn't.</text>
  <line x1="148" y1="8" x2="148" y2="242" stroke-dasharray="4 4" style="stroke: var(--viz-line)"/>
  <text x="166" y="20" font-size="13" font-weight="700">A distributed system</text>
  <rect x="160" y="36" width="146" height="28" rx="10" style="fill: var(--viz-panel); stroke: var(--viz-c6)"/>
  <polygon points="186,64 200,64 194,114" style="fill: var(--viz-panel); stroke: var(--viz-c6)"/>
  <rect x="187" y="62" width="12" height="4" style="fill: var(--viz-panel); stroke: none"/>
  <text x="233" y="55" font-size="12" text-anchor="middle">Did my write succeed?</text>
  <line x1="215.5" y1="126.1" x2="309.8" y2="58.7" style="stroke: var(--viz-muted)"/>
  <line x1="218.6" y1="131.9" x2="307.9" y2="100.0" style="stroke: var(--viz-muted)"/>
  <line x1="220.0" y1="140.0" x2="307.0" y2="140.0" style="stroke: var(--viz-muted)"/>
  <line x1="218.6" y1="148.1" x2="307.9" y2="180.0" style="stroke: var(--viz-muted)"/>
  <line x1="215.5" y1="153.9" x2="309.8" y2="221.3" stroke-dasharray="5 4" style="stroke: var(--viz-muted)"/>
  <circle cx="196" cy="140" r="24" style="fill: var(--viz-c6-soft); stroke: var(--viz-c6)"/>
  <text x="196" y="144" font-size="12" font-weight="600" text-anchor="middle">Client</text>
  <text x="264" y="146" font-size="17" font-weight="700" text-anchor="middle" class="viz-halo" style="fill: var(--viz-warn)">?</text>
  <text x="263" y="170" font-size="17" font-weight="700" text-anchor="middle" class="viz-halo" style="fill: var(--viz-warn)">?</text>
  <text x="263" y="194" font-size="17" font-weight="700" text-anchor="middle" class="viz-halo" style="fill: var(--viz-warn)">?</text>
  <circle cx="322" cy="50" r="15" style="fill: var(--viz-ok-soft); stroke: var(--viz-ok)"/>
  <circle cx="322" cy="95" r="15" style="fill: var(--viz-ok-soft); stroke: var(--viz-ok)"/>
  <circle cx="322" cy="140" r="15" style="fill: var(--viz-bad-soft); stroke: var(--viz-bad)"/>
  <line x1="314" y1="132" x2="330" y2="148" stroke-width="2.5" style="stroke: var(--viz-bad)"/>
  <line x1="330" y1="132" x2="314" y2="148" stroke-width="2.5" style="stroke: var(--viz-bad)"/>
  <circle cx="322" cy="185" r="15" style="fill: var(--viz-warn-soft); stroke: var(--viz-warn)"/>
  <circle cx="322" cy="230" r="15" stroke-dasharray="4 3" style="fill: var(--viz-node); stroke: var(--viz-muted)"/>
  <text x="344" y="54" font-size="12">OK</text>
  <text x="344" y="99" font-size="12">OK</text>
  <text x="344" y="144" font-size="12">crashed</text>
  <text x="344" y="189" font-size="12">slow?</text>
  <text x="344" y="234" font-size="12">unreachable?</text>
</svg>`,
          caption: `One computer is designed to fail completely. In a cluster, some part is always broken, but which part can change unpredictably. All the client can see is whether replies come back. A crashed node, a slow one and an unreachable one all look the same.`,
        },
        {
          type: "text",
          html: `<h3>Two philosophies of large-scale computing</h3>
<p>Supercomputers run long batch jobs like weather simulations and molecular dynamics. That's <strong>high-performance computing</strong> (HPC). A job saves its state to durable storage at regular intervals. Each saved state is a <strong>checkpoint</strong>.</p>
<p>If any node fails, the whole cluster stops and the job restarts from the last checkpoint. It's like a kernel panic on one giant computer: the cluster turns a partial failure into a total one on purpose.</p>
<p><strong>Internet services</strong> must answer users quickly at all hours. They can't stop everything to restart, and the way they run makes partial failure unavoidable:</p>
<ul>
<li><strong>Commodity machines.</strong> Services run on many inexpensive servers. They cost less per unit of work but fail more often than specialized hardware.</li>
<li><strong>Commodity networks.</strong> Datacenters use IP and Ethernet, not the specialized meshes and toruses that connect supercomputers. Clos-style layouts give them high bisection bandwidth, meaning lots of capacity between the two halves of the network. Every packet passes through switches with queues, as the timeouts section explains.</li>
<li><strong>Scale.</strong> With thousands of nodes, it's reasonable to assume <em>something</em> is broken at every moment. A stop-and-restart strategy would spend more time recovering than working.</li>
<li><strong>Continuous operation.</strong> The service has to keep answering requests through rolling upgrades, restarts and machine replacements.</li>
<li><strong>Geography.</strong> To keep data close to users, datacenters on several continents talk over the internet. It's slower and less reliable than a local network.</li>
</ul>`,
        },
        {
          type: "compare",
          title: "Two ways to live with failing nodes",
          items: [
            {
              title: "Supercomputer (HPC)",
              tone: "info",
              html: `Run batch jobs on specialized hardware and networks. Save state regularly. If any node fails, stop everything and restart from the last checkpoint. Partial failure becomes total failure. That's simple to reason about, and it's acceptable because nobody is waiting on a reply right now.`,
            },
            {
              title: "Online service (cloud)",
              tone: "warn",
              html: `Answer users on everyday servers and networks. Something is always failing, but users expect answers in milliseconds. The software has to keep serving even when parts are down, slow or unreachable. Tolerating partial failure in software is the only option.`,
            },
          ],
        },
        {
          type: "analogy",
          title: "A phone call that goes quiet",
          html: `<p>You're on a call and the other end goes silent. Are they thinking? Did they put the phone down to answer the door? Did the line drop? From your side, all three sound the same.</p>
<p>You can say "hello?", wait, or call back. The silence itself doesn't tell you what happened. Every node in a distributed system is always in this position with every other node.</p>`,
        },
        {
          type: "text",
          html: `<h3>Reliable systems from unreliable parts</h3>
<p><strong>Fault tolerance in software</strong> means the system keeps working, perhaps at reduced capacity, even while parts fail. A disk or radio link can use <strong>error-correcting codes</strong> to deliver the right bits even when the channel flips a few. IP may drop, delay, duplicate or reorder packets. TCP resends missing data and gives the application a stream of bytes in order, without duplicates.</p>
<p>There's always a limit. An error-correcting code fixes a few flipped bits, not interference that wipes out a whole block. TCP hides loss and reordering, but it can't hide <em>delay</em>. A packet that's sent again simply arrives late. If the link is cut, all TCP can do is eventually report that the connection died.</p>
<p>A well-built system can be more reliable than its parts. It can't be perfectly reliable. Any fault it can't hide shows up at the layer above it.</p>
<p>Assume anything that can go wrong will, and decide ahead of time how the system should react. If you don't know what your software does when a link fails, assume the answer is "badly" and find out. <strong>Inject faults on purpose</strong>: kill processes, cut links, slow disks and skew clocks. Do it in testing and sometimes in production.</p>
<p>Decades ago, people wrote down many of the assumptions these tests expose as the <strong>fallacies of distributed computing</strong>. They include assuming the network is reliable, secure and homogeneous, meaning the same throughout. Other fallacies: latency is zero, bandwidth is infinite, and transport costs nothing. The list also assumes the topology never changes and there's only one administrator.</p>
<p>The next two sections look at networks, then two more look at clocks. After process pauses, we'll see what nodes can know for sure when they use majorities and fencing tokens, or when other nodes lie. System models spell out the assumptions behind it all. Chapter 9 builds on this groundwork with tools for agreement, especially consensus.</p>`,
        },
        {
          type: "callout",
          tone: "modern",
          title: "Gray failure: partial even inside one component",
          html: `<p>Failures are often partial even <em>within</em> a single component. A disk might serve most reads in milliseconds and a few in seconds. A network card might drop a small fraction of its packets. A server can pass every health check while timing out on one client's requests.</p>
<p>Drawing on experience at Microsoft, Huang et al. named this <strong>gray failure</strong> at HotOS 2017. They traced it to <strong>differential observability</strong>: the failure detector sees a healthy component while its users see a broken one.</p>
<p>They argue that many major cloud incidents come from components that half work rather than ones that crash outright. To spot these failures, measure health from the users' side too. A heartbeat alone won't tell you what they're seeing.</p>`,
        },
        {
          type: "realworld",
          items: [
            {
              org: "Gunawi et al.",
              year: "FAST 2018",
              tag: "fail-slow",
              html: `"Fail-Slow at Scale" collected 101 reports of hardware that still worked but ran far below its expected speed. The reports came from large production clusters at 12 institutions and covered disks, SSDs, CPUs, memory and network gear. Faults could change form and spread. A single slow part could drag down a whole system built to survive crashes, because nothing had actually stopped working.`,
            },
            {
              org: "Sun Microsystems",
              year: "1990s",
              tag: "fallacies",
              html: `L Peter Deutsch and colleagues at Sun listed the false assumptions newcomers make about networked systems. James Gosling later added an eighth. The next two sections look at the first pair: "the network is reliable" and "latency is zero".`,
            },
            {
              org: "Netflix",
              year: "2010–2012",
              tag: "fault injection",
              html: `Deliberate fault injection, popularized by Netflix's Chaos Monkey (<a href="#/ch1/learn/reliability">Chapter 1</a>), is how teams prove their partial-failure handling actually works.`,
            },
          ],
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>Interviewers want to see how failures shape your design before you draw any boxes. A good answer goes like this. Every network call can succeed, fail, or end with its outcome <em>unknown</em>. Assume some part of the system is always failing.</p>
<p>Put a timeout on every remote call and retry only operations that are safe to repeat. Explain what you'll do when a dependency is slow rather than down. Say which failures you'll tolerate and which will only raise an alert. If you treat a network call like a local function call, you won't address failure until someone asks "what if this box dies?"</p>`,
        },
        {
          type: "quiz",
          q: "A 10,000-node online service borrows a trick from supercomputers. If any node fails, the service stops and restarts from its last checkpoint. What goes wrong?",
          options: [
            "Nothing. Checkpointing makes the cluster behave like a single reliable machine",
            "Some node is almost always failing at that scale. The service spends most of its time restarting, and users can't wait",
            "Commodity disks can't store checkpoints",
            "Restarting from a checkpoint violates the CAP theorem",
          ],
          answer: 1,
          explain: `With 10,000 machines, failures are constant, so the service would barely get any work done between restarts. A is tempting because HPC batch jobs can stop everything and resume from a checkpoint, but a website can't make users wait. Commodity disks can store checkpoints (C), and CAP is about network partitions, not restarts (D).`,
        },
      ],
    },
    // ------------------------------------------------------------------ 2
    {
      id: "unreliable-networks",
      title: "A missing reply tells you almost nothing",
      kicker: "Unreliable networks",
      concepts: ["unreliable-networks", "network-partition", "two-generals-problem"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>If you ask a service to charge a customer and hear nothing back, the money might already be gone. Find out what happened or make sure asking again can't charge the customer twice.</p>` },
        {
          type: "problem",
          html: `<p>A checkout service sends <code>charge $10</code> to the payment service and waits. Nothing comes back. The tempting conclusion is that the payment service is down, so checkout either retries or fails over to another payment node.</p>
<p>Both reactions can be wrong. If the charge went through and only the reply was lost, the retry charges the customer twice. Or the payment node may have paused to free unused memory, which is called garbage collection. If another node takes over, both think they're responsible. The paused one can wake up and finish its work anyway. Checkout can't tell these cases apart, and there are other possibilities too.</p>`,
        },
        {
          type: "idea",
          html: `<p>When a request goes unanswered, the sender can't tell whether the request, the remote node or the reply failed. The honest answer is <strong>outcome unknown</strong>. Design the system around that.</p>`,
        },
        {
          type: "text",
          html: `<h3>Six fates of a request</h3>
<p>The machines in a typical distributed system share neither memory nor disks. They work together only by sending messages over an <strong>asynchronous packet network</strong>, usually Ethernet and IP. "Asynchronous" means there's no promise about <em>when</em> a packet arrives, or whether it arrives at all. Say you send a request and wait for a response:</p>
<ol>
<li>The <strong>request is lost</strong>: a cable was unplugged, or a switch dropped it.</li>
<li>The request is <strong>waiting in a queue</strong> and will be delivered later, because the network or the recipient is overloaded.</li>
<li>The remote node has <strong>crashed</strong> or been powered off.</li>
<li>The remote node has <strong>temporarily stopped responding</strong>, for example in a long garbage-collection pause, and will carry on later.</li>
<li>The remote node <strong>processed the request, but the response was lost</strong>, perhaps by a misconfigured switch.</li>
<li>The remote node processed it, but the <strong>response is delayed</strong>, because the network or your own machine is overloaded.</li>
</ol>
<p>In cases 5 and 6, the server already did the work. In cases 2 and 4, it'll do the work once the request leaves the queue or the pause ends. In case 3, the node could have crashed just before or just after changing something. In most cases, the work either happened or could still happen. All you can say about a missing reply is <strong>"outcome unknown"</strong>.</p>
<p>The sender has exactly one tool: a <strong>timeout</strong>. After a while it stops waiting and assumes no response is coming. But a timeout ends the waiting, not the uncertainty. The request may still be in a queue and arrive after the sender gives up. In the visualization below, you're the sender.</p>`,
        },
        {
          type: "viz",
          id: "ch8/no-reply",
          title: "What happened to my request?",
          caption: `Try Mystery mode first. Press Send and watch only the client side. Guess whether the customer was charged before the answer appears. Then pick Reply lost, press Send, and press Retry after the timeout. Notice the charge counter reaches 2. Finally, turn on "Server remembers request IDs" and repeat with Request queued. The server answers the duplicate with the saved result. The customer is charged once, whatever the timing.`,
        },
        {
          type: "text",
          html: `<p>The client's view never changed: a request left, a timer ran out. You saw lost requests, garbage-collection (GC) pauses and dropped replies only because you could look beyond the client's side. A real client can't do that. Whenever the first attempt had in fact succeeded, retrying blindly charged the customer twice. That includes the nasty case where the original request was only delayed and landed <em>after</em> the retry.</p>
<p>The fix you switched on at the end is a request ID that the server remembers. It makes the retry <strong>idempotent</strong>: doing it twice has the same effect as doing it once. It's a fix for <a href="#/ch4/learn/dataflow-services">Chapter 4</a>'s warning that a retry may do the work twice. <a href="#/ch12/learn/end-to-end-argument">Chapter 12</a> takes the idea further with end-to-end deduplication. Build in safe retries, because the network won't tell you which case you're in.</p>`,
        },
        {
          type: "callout",
          tone: "history",
          title: "The Two Generals problem",
          html: `<p>Why can't the client get a definite answer by sending more messages? Picture two generals on opposite hills who must attack together. They can only talk through messengers who might be captured along the way. General A sends "attack at dawn" but won't attack unless she knows the message arrived. So B sends an acknowledgment.</p>
<p>Now B can't be sure <em>his</em> message arrived. A acknowledges the acknowledgment, and so on. Whoever sends the last message can't know it got through. No finite number of messages makes both sides certain. The puzzle was first described in 1975, and Jim Gray named it in 1978.</p>
<p>Real systems don't escape it. They work around it: they ask again with a status query or an idempotent retry, reconcile afterwards, or let a majority decide, as the section on majorities shows. Don't confuse it with the <strong>Byzantine Generals</strong> problem, covered later in this chapter, where the messages arrive but some generals lie. It's also different from <strong>FLP</strong>, an impossibility result about asynchrony and crashes (Chapter 9).</p>`,
        },
        {
          type: "text",
          html: `<h3>Network faults are not rare</h3>
<p>Network faults happen even in a single datacenter run by one company. One study cited in the book found about 12 a month in a medium-sized datacenter. Half cut off a single machine and half cut off an entire rack. <strong>Human error</strong>, like misconfiguring a switch, is a major cause. That's why redundant network gear helps less than you'd hope: the same bad change can take out both switches.</p>
<p>Public clouds such as EC2 often see short-lived network glitches. A switch software upgrade can change how the network is laid out. While that happens, packets may be delayed for more than a minute. Sharks have bitten undersea cables.</p>
<p>A network interface can even fail in <strong>one direction only</strong>. It drops every incoming packet while sending outgoing ones just fine. The node then looks alive to some observers and dead to others.</p>
<p>When one part of the network is cut off from another, that's a <strong>network partition</strong>, or netsplit. Partitions are often <strong>partial</strong>. A can reach B and B can reach C, yet A can't reach C. Or traffic flows one way but not the other. Nodes then disagree about who's alive, so an algorithm that assumes they all see the same thing goes wrong.</p>
<p>You don't have to <em>tolerate</em> every network fault. If your network is usually reliable, showing users an error during a rare outage can be fine. But you can't skip knowing how your software reacts, because behavior nobody planned for can be arbitrarily bad. A cluster could deadlock and stop serving requests even after the network recovers. It could also lose data.</p>
<p>Find out by causing network faults on purpose. That's how Jepsen tests databases.</p>`,
        },
        {
          type: "callout",
          tone: "insight",
          title: "Two different kinds of \"partition\"",
          html: `<p>A <strong>network partition</strong> is a communication failure: some nodes can't reach others. It has nothing to do with <strong>data partitioning</strong>, or sharding, from Chapter 6, where you deliberately split a dataset across nodes. The shared word causes real confusion, especially around the "P" in CAP. That "P" always means the network kind.</p>
<p>A network partition doesn't have to split the network cleanly or affect traffic in both directions. Partial and one-way partitions are common and especially tricky: nodes disagree about who they can reach.</p>`,
        },
        {
          type: "realworld",
          items: [
            {
              org: "Jepsen (Kyle Kingsbury)",
              year: "2013–",
              tag: "fault injection",
              html: `Since 2013, Jepsen has tested real databases by injecting network partitions and recording what clients do. It's repeatedly found databases that lost writes they'd acknowledged or served stale data. Early tests of MongoDB, Elasticsearch and Redis Sentinel are well-known examples.`,
            },
            {
              org: "Alquraan et al.",
              year: "OSDI 2018",
              tag: "study",
              html: `"An Analysis of Network-Partitioning Failures in Cloud Systems" looked at 136 failures caused by partitions across 25 widely used distributed systems. 80% had catastrophic effects, most often data loss. In 29% of cases, the partition was <em>partial</em>: only some nodes couldn't reach each other.`,
            },
            {
              org: "Bailis & Kingsbury",
              year: "2014",
              tag: "survey",
              html: `"The Network is Reliable" (ACM Queue) collected public postmortems of partitions within and between datacenters. Some came from misconfigured switches or failed network cards. Others came from maintenance mistakes or bugs in network gear. It's evidence against the idea that partitions are rare.`,
            },
          ],
        },
        {
          type: "text",
          html: `<h3>Detecting faults: the rare cases where you get a hint</h3>
<p>A load balancer needs to stop sending traffic to a dead backend. A single-leader database needs to promote a follower when its leader fails (Chapter 5). Both need to spot failures automatically. Sometimes you get one of the signals below, but each tells you only a little. And each tends to vanish exactly when you need it most, such as when the whole machine loses power or the network itself is what broke.</p>
<p>None of these signals tells you a request <em>succeeded</em>. You need the application on the other side to say so. When something goes wrong, a layer of the stack might report an error, but assume you'll hear nothing. Retry a few times, wait for a timeout, and eventually declare the node dead if you still hear nothing.</p>`,
        },
        {
          type: "table",
          title: "Signals a sender might get",
          headers: ["Signal", "What it tells you", "What it doesn't"],
          rows: [
            ["Connection refused (TCP RST, or reset)", "The machine answers, but nothing is listening on that port. The process probably died.", "Whether the process handled requests sent before it crashed"],
            ["Peer notification script (HBase does this)", "The process crashed but the operating system is still running. Other nodes can take over without waiting for a timeout.", "You get no notification if the whole machine died or lost power."],
            ["Switch reports a link down", "If you can ask the switch through its management interface, it can tell you a physical link is down. The machine might be off.", "You can't get this over the internet, in shared datacenters without switch access, or when the management network itself is unreachable."],
            ["ICMP Destination Unreachable", "A router believes the destination can't be reached", "Routers have no special insight into failures. They can be wrong, or say nothing."],
            ["Silence", "Something went wrong or is just slow", "You can't tell which of the six things happened. Silence is the common case."],
          ],
        },
        {
          type: "callout",
          tone: "warning",
          title: "A TCP acknowledgment is not a success",
          html: `<p><em>Within one connection</em>, TCP resends missing data and delivers bytes in order without duplicates. It puts no limit on how long delivery might take. A TCP acknowledgment only means the other machine's <strong>kernel</strong> put the bytes in a buffer. The application could crash before reading them, or read them and crash before committing.</p>
<p>If the connection breaks, you can't tell how much of what you sent the application actually processed. Only a reply from that application, or its answer to a status query, tells you the operation happened. That's the end-to-end argument of Chapter 12.</p>`,
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>"Your call to the payment provider timed out. What do you do?" Interviewers want to know how you'll avoid a second charge. A good answer goes like this. Treat a timeout as an <em>unknown outcome</em>, not a failure, and never assume the charge didn't happen.</p>
<p>Give every charge a unique <strong>idempotency key</strong>, an ID that Stripe's API accepts on each request. Retry with the same key to get the original result without charging again, or ask the provider for that key's status before deciding.</p>
<p>Space out retries with backoff and cap the number of attempts. If you still don't know, mark the order as <em>pending</em> so you can check and reconcile it later. Don't tell the user the charge failed. For a bonus point, note that failing over to another region is also a retry, with the same risk of a duplicate charge.</p>`,
        },
        {
          type: "quiz",
          q: "A client's POST /transfer times out after 5 seconds. Which conclusion is justified?",
          options: [
            "The transfer did not happen, so it is safe to retry",
            "The server is down, so the client should fail over to a replica",
            "The transfer may or may not have happened. Only the server can answer, through a status query or an idempotent retry",
            "The network dropped the request",
          ],
          answer: 2,
          explain: `The request or reply may be lost or delayed, or the server may have crashed or paused. The transfer might already be done, or it might happen once the request leaves the queue or the server resumes. A is the common trap: you risk transferring the money twice. With B, two nodes could act if the original server was only paused. D is just one possibility. Only the server can settle it, through a status query or a retry it recognizes as a duplicate.`,
        },
      ],
    },
    // ------------------------------------------------------------------ 3
    {
      id: "timeouts-and-delays",
      title: "Every timeout is a bet",
      kicker: "Failure detection",
      concepts: ["timeouts", "queueing-delays", "phi-accrual-failure-detector", "circuit-vs-packet-switching"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>If you give up waiting too soon, you can mistake a busy machine for a broken one and make the slowdown worse. Measure how long replies take under different loads before deciding how long to wait.</p>` },
        {
          type: "problem",
          html: `<p>A load balancer must stop sending traffic to a dead backend. A database must promote a follower when its leader dies. A storage system must make new copies of data from a failed disk. Since silence is the only clue all these systems can count on, they all need a timeout. It's tempting to pick a short, fixed one, say 500 ms, "so failover is fast".</p>
<p>Then the evening peak arrives. Queues grow, and a few healthy nodes miss the 500 ms deadline and get declared dead. Their traffic moves to the remaining nodes, which slow down and miss the deadline too. That's a <strong>cascading failure</strong> made entirely of nodes that were working.</p>
<p>A paused node can be replaced in the middle of a task, so the work happens twice. Set a long timeout instead and users may stare at errors for a long time before anyone notices a real crash.</p>`,
        },
        {
          type: "idea",
          html: `<p>Packet networks and shared machines queue work, so delays have no upper bound. A timeout trades false alarms against slow detection. Use <strong>measured latency distributions</strong>, meaning how often you see waits of different lengths, to set it. Adjust it as conditions change if you can, and never treat a timeout as proof that a node died.</p>`,
        },
        {
          type: "text",
          html: `<h3>The timeout that would be perfect, if networks cooperated</h3>
<p>Suppose the network promised that every packet arrives within some time <span class="mono">d</span> or is lost, never later. And suppose every working node were guaranteed to handle a request within time <span class="mono">r</span>. Every successful request then gets a reply within <span class="mono">2d&nbsp;+&nbsp;r</span>. A timeout of exactly that length would detect failures as fast as physics allows, without false alarms.</p>
<p>Real systems offer neither guarantee. Asynchronous networks have <strong>unbounded delays</strong>: they try to deliver packets quickly, but there's no upper limit on the wait. Most server software can't promise a maximum response time either, as the section on process pauses explains.</p>
<p>Even a bound that holds 99.99% of the time isn't enough. If the detector declares nodes dead whenever a packet takes longer than <span class="mono">d</span>, they'll flip between "dead" and "alive" whenever the bound is broken.</p>`,
        },
        {
          type: "diagram",
          title: "Where a packet waits",
          svg: `<svg viewBox="0 0 640 258" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="A packet's path from sender app through TCP buffer, NIC and switch to the receiver's NIC, hypervisor, OS run queue and application thread pool; five of the eight stages are queues">
  <defs>
    <marker id="c8d-pw-m" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill: var(--viz-muted)"/></marker>
    <marker id="c8d-pw-b" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill: var(--viz-bad)"/></marker>
  </defs>
  <path d="M551,54 C551,22 243,22 243,51" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#c8d-pw-b)" style="fill: none; stroke: var(--viz-bad)"/>
  <text x="397" y="16" font-size="12" text-anchor="middle" style="fill: var(--viz-bad)">packet dropped? TCP resends it after a timeout</text>
  <rect x="22" y="56" width="134" height="62" rx="8" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
  <text x="89" y="80" font-size="13" font-weight="600" text-anchor="middle">Sender app</text>
  <text x="89" y="99" font-size="12" text-anchor="middle" style="fill: var(--viz-muted)">calls send()</text>
  <rect x="176" y="56" width="134" height="62" rx="8" style="fill: var(--viz-warn-soft); stroke: var(--viz-warn)"/>
  <text x="243" y="80" font-size="13" font-weight="600" text-anchor="middle">TCP send buffer</text>
  <text x="243" y="97" font-size="12" text-anchor="middle">flow control:</text>
  <text x="243" y="112" font-size="12" text-anchor="middle">sender throttled</text>
  <rect x="330" y="56" width="134" height="62" rx="8" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
  <text x="397" y="80" font-size="13" font-weight="600" text-anchor="middle">Sender NIC</text>
  <text x="397" y="99" font-size="12" text-anchor="middle" style="fill: var(--viz-muted)">onto the wire</text>
  <rect x="484" y="56" width="134" height="62" rx="8" style="fill: var(--viz-warn-soft); stroke: var(--viz-warn)"/>
  <text x="551" y="80" font-size="13" font-weight="600" text-anchor="middle">Switch</text>
  <text x="551" y="97" font-size="12" text-anchor="middle">busy output port:</text>
  <text x="551" y="112" font-size="12" text-anchor="middle">queue or drop</text>
  <line x1="157" y1="87" x2="174" y2="87" stroke-width="1.5" marker-end="url(#c8d-pw-m)" style="stroke: var(--viz-muted)"/>
  <line x1="311" y1="87" x2="328" y2="87" stroke-width="1.5" marker-end="url(#c8d-pw-m)" style="stroke: var(--viz-muted)"/>
  <line x1="465" y1="87" x2="482" y2="87" stroke-width="1.5" marker-end="url(#c8d-pw-m)" style="stroke: var(--viz-muted)"/>
  <path d="M551,119 V144 H89 V167" stroke-width="1.5" marker-end="url(#c8d-pw-m)" style="fill: none; stroke: var(--viz-muted)"/>
  <text x="320" y="161" font-size="12" text-anchor="middle" style="fill: var(--viz-muted)">into the receiving machine</text>
  <rect x="22" y="170" width="134" height="62" rx="8" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
  <text x="89" y="194" font-size="13" font-weight="600" text-anchor="middle">Receiver NIC</text>
  <text x="89" y="213" font-size="12" text-anchor="middle" style="fill: var(--viz-muted)">packet arrives</text>
  <rect x="176" y="170" width="134" height="62" rx="8" style="fill: var(--viz-warn-soft); stroke: var(--viz-warn)"/>
  <text x="243" y="194" font-size="13" font-weight="600" text-anchor="middle">Hypervisor</text>
  <text x="243" y="211" font-size="12" text-anchor="middle">VM descheduled:</text>
  <text x="243" y="226" font-size="12" text-anchor="middle">tens of ms</text>
  <rect x="330" y="170" width="134" height="62" rx="8" style="fill: var(--viz-warn-soft); stroke: var(--viz-warn)"/>
  <text x="397" y="194" font-size="13" font-weight="600" text-anchor="middle">OS run queue</text>
  <text x="397" y="213" font-size="12" text-anchor="middle">all cores busy</text>
  <rect x="484" y="170" width="134" height="62" rx="8" style="fill: var(--viz-warn-soft); stroke: var(--viz-warn)"/>
  <text x="551" y="194" font-size="13" font-weight="600" text-anchor="middle">App thread pool</text>
  <text x="551" y="213" font-size="12" text-anchor="middle">all workers busy</text>
  <line x1="157" y1="201" x2="174" y2="201" stroke-width="1.5" marker-end="url(#c8d-pw-m)" style="stroke: var(--viz-muted)"/>
  <line x1="311" y1="201" x2="328" y2="201" stroke-width="1.5" marker-end="url(#c8d-pw-m)" style="stroke: var(--viz-muted)"/>
  <line x1="465" y1="201" x2="482" y2="201" stroke-width="1.5" marker-end="url(#c8d-pw-m)" style="stroke: var(--viz-muted)"/>
  <rect x="22" y="241" width="16" height="11" rx="2" style="fill: var(--viz-warn-soft); stroke: var(--viz-warn)"/>
  <text x="46" y="251" font-size="12" style="fill: var(--viz-muted)">a queue: the wait here has no fixed upper bound</text>
</svg>`,
          caption: `Every amber box is a queue. The time spent waiting in these queues has no upper bound. The hypervisor stage only applies to virtual machines. Follow the dashed red arc: the packet drops and TCP sends it again. The application sees only the extra delay.`,
        },
        {
          type: "text",
          html: `<h3>Where the delay comes from: queues</h3>
<p>Most variation in network delay comes from <strong>queueing</strong>. TCP's flow control and congestion avoidance can hold data in the sender's buffer before it reaches the network. When packets from several senders hit the same output port at once, the switch queues them. When that queue fills, the switch drops packets. TCP resends them after a timeout, so the application sees the delay but not the loss.</p>
<p>On a virtual machine, another VM might take over the CPU core for tens of milliseconds. The hypervisor holds incoming data in a buffer while the guest waits for its turn. If every core is busy, the receiving operating system queues the request until a thread can take it.</p>
<p>In a shared datacenter or public cloud, customers share links, switches and sometimes CPUs. A neighbor's batch job, say a big MapReduce shuffle, can use up a link you depend on. These <strong>noisy neighbors</strong> make delays swing wildly, and you can't control them.</p>
<p>Queues also explain <em>when</em> things go wrong. The simplest queueing model, M/M/1, has one server and requests that arrive at random. To get the average time a request spends in the system, divide its service time by (1 − utilization), the fraction of capacity that's idle. At 50% load, that doubles the service time. At 90%, it takes ten times as long; at 99%, a hundred times as long.</p>
<p>As you approach full capacity, latency shoots up. That's why timeouts misfire at your busiest moments, exactly when an unnecessary failover hurts most.</p>
<p>Video calls and voice over IP generally use <strong>UDP</strong> instead of TCP. There's no point in resending audio a second late. The app skips it and you hear a moment of silence instead of waiting. UDP can't remove switch queues, but it avoids TCP's flow-control and retransmission delays. You give up some reliability for more predictable delays.</p>
<p>In the sandbox, monitor <strong>M</strong> expects a heartbeat, a message saying "I'm alive", from node <strong>B</strong> every second. The chart compares the gap between heartbeats with the detector's threshold. A red band means M declared B dead.</p>
<p>Set the timeout, or the φ threshold in Adaptive mode. You can also change the network load and how often B pauses for garbage collection. Crash B for real to see how long detection takes.</p>`,
        },
        {
          type: "viz",
          id: "ch8/failure-detector",
          title: "Tuning a failure detector",
          caption: `This uses a simplified φ accrual model. Set Network load to 90% with a 1.2 s timeout and press Run. Each red band shows M declaring B dead while B is still alive. Raise the timeout until the false alarms stop. Then press Crash B to see how long detection takes. No fixed timeout gives you both zero false alarms and fast detection. Switch to Adaptive (φ) and watch the threshold rise with load, then climb further with frequent GC pauses.`,
        },
        {
          type: "text",
          html: `<h3>Choosing a timeout: measure, then adapt</h3>
<p>There's no single correct value. A short timeout catches crashes fast but cries wolf under load. A long one rarely cries wolf but can miss a dead node for seconds. What you <em>can</em> do is choose with data.</p>
<p>Measure round-trip times over a long period and across many machines. Look at the tail percentiles from Chapter 1, where the slow requests show up, rather than the average. Base your timeout on those measurements and on what each kind of mistake costs your application.</p>
<p>Better still, keep measuring. An <strong>adaptive timeout</strong> tracks response times and how much they vary, called <strong>jitter</strong>. It moves the threshold to match. TCP's retransmission timeout works this way: it adds four times the mean deviation to a smoothed round-trip time.</p>
<p>Akka and Cassandra use the <strong>φ accrual failure detector</strong> from Hayashibara et al. (2004). It models the gaps between heartbeats and reports a <em>suspicion level</em>, φ, instead of a yes/no answer. At φ = 8, the model puts the probability of a heartbeat this late at about 10<sup>−8</sup>. The application decides what score is high enough to act on.</p>
<p>φ is only as good as its model. Real delays are heavy-tailed: very long waits happen more often than normal or exponential approximations predict. That's why practical thresholds sit at 8 or higher. Try 6 GC pauses a minute in Adaptive mode. Once the detector learns that long pauses are normal, it takes longer to spot a real crash. Adapting changes the trade-off; it doesn't remove it.</p>
<p>Production systems can mark a node <strong>suspected</strong> before it's <strong>declared dead</strong>. Ask several observers to confirm, or probe through other nodes. That way, a bad link from one observer can't condemn a healthy peer. Also limit how fast recovery runs: making new replicas and failing over add load just when the system is struggling.</p>`,
        },
        {
          type: "tradeoffs",
          title: "Shorter timeouts (longer ones reverse the trade-off)",
          prosLabel: "What a shorter timeout buys",
          consLabel: "What a shorter timeout costs",
          pros: [
            "You spot crashed nodes sooner, so users spend less time waiting or seeing errors",
            "Failover is faster, and load balancers stop sending traffic to dead backends sooner",
            "Callers wait less, so a dead peer doesn't tie up threads and connections for as long",
          ],
          cons: [
            "False alarms when queues or GC pauses push a response past the deadline",
            "A node declared dead mid-task may still finish while its replacement repeats the work",
            "More failovers raise the risks described in Chapter 5: split brain and lost writes",
            "Failures can spread when a supposedly dead node's work lands on other nodes that are already struggling",
          ],
        },
        {
          type: "realworld",
          items: [
            {
              org: "AWS EBS (US-East)",
              year: "2011",
              tag: "re-mirroring storm",
              html: `On April 21, 2011, a network configuration change shifted traffic onto a lower-capacity network. Many EBS storage nodes lost contact with their replicas and all started looking for space to make new copies. The "re-mirroring storm" used up the cluster's capacity, and some volumes stayed impaired for days. When detectors fire all at once, a network blip becomes a load spike.`,
            },
            {
              org: "Amazon DynamoDB (US-East)",
              year: "2015",
              tag: "retry amplification",
              html: `DynamoDB's September 2015 outage had the same shape, driven by retries. Storage servers timed out while fetching their partition membership. They tried again, adding traffic to a metadata service that was already overloaded. <a href="#/ch6/learn/rebalancing-operations">Chapter 6</a> tells the full story.`,
            },
            {
              org: "Apache Cassandra and Akka",
              tag: "φ accrual",
              html: `Both use a φ accrual failure detector. Instead of a fixed timeout, Cassandra uses past gaps between gossip heartbeats to decide whether a peer is down. Set the threshold with <code>phi_convict_threshold</code>, which defaults to 8.`,
            },
            {
              org: "Linux TCP",
              tag: "the default is too long",
              html: `With <code>tcp_retries2</code> at its default of 15, Linux keeps resending data on an established connection for roughly 15 minutes before giving up. The kernel documentation gives a hypothetical timeout of about 924.6 seconds. Applications need their own, much shorter timeouts.`,
            },
          ],
        },
        {
          type: "text",
          html: `<h3>Why not build a network that promises a deadline?</h3>
<p>The telephone network could promise a maximum delay. It set up a <strong>circuit</strong> for each call: a fixed slice of bandwidth reserved along the whole route until the call ends. An ISDN line, for example, runs at a fixed 4,000 frames per second. Each call gets 16 bits of each frame in each direction.</p>
<p>Nobody else can use that slot, so there's no queue for it. The end-to-end delay has a fixed maximum. That's a <strong>synchronous</strong> network.</p>
<p>Datacenters and the internet use <strong>packet switching</strong> because traffic comes in bursts. A voice call needs a steady trickle of bandwidth for minutes. A web page, an email or a file transfer doesn't need a fixed rate. It just needs to finish as fast as possible.</p>
<p>A circuit big enough for a burst would sit idle most of the time. A small one would slow transfers down. With packets, senders use whatever capacity is free, and TCP adjusts its rate to match. The price of that efficiency is queueing, with no upper bound on the delay.</p>
<p>ATM, a 1980s rival to Ethernet, mixed circuit and packet ideas. InfiniBand's link-layer flow control cuts down on queueing, although links can still get congested. A packet network can also mimic circuits by prioritizing traffic (quality of service) and limiting how fast senders can send (admission control).</p>
<p>None of these approaches is enabled in today's multi-tenant datacenters, public clouds or the internet. Assume you'll see congestion, queues and delays with no fixed upper limit.</p>`,
        },
        {
          type: "compare",
          title: "Two ways to share a wire",
          items: [
            {
              title: "Telephone circuit",
              tone: "info",
              html: `Each call gets reserved bandwidth along the whole route. On ISDN that's 16 bits in each of 4,000 frames per second. With no queues, the delay is predictable and has a fixed maximum. The slot goes to waste when the call is silent, and the call can't go any faster than its slot allows.`,
            },
            {
              title: "Datacenter packet network",
              tone: "warn",
              html: `Senders share links, and TCP uses whatever capacity is free. That keeps links busy and makes bulk transfers fast. But delay depends on everyone else's traffic. Queues build up at busy ports, with no upper limit on how long a packet can take.`,
            },
          ],
        },
        {
          type: "callout",
          tone: "insight",
          title: "Variable delay is a cost decision",
          html: `<p>Delays without an upper limit come from a design choice. With <strong>static partitioning</strong>, you reserve capacity up front, as with a circuit or a fixed CPU slice per tenant. You get a maximum delay, but any reserved capacity you don't use goes to waste.</p>
<p>With <strong>dynamic sharing</strong>, whoever needs capacity can use it. That's how packet networks, thread scheduling and multi-tenant clouds get far more work out of the same hardware. The wait varies with demand. Most systems choose to keep their hardware busy, and that's usually the right choice. But it means your software, not the network, has to cope with the longest waits.</p>`,
        },
        {
          type: "callout",
          tone: "modern",
          title: "Gossip-based failure detection",
          html: `<p>Large clusters rarely rely on one monitor watching everyone. In <strong>SWIM</strong> (Das, Gupta and Motivala, 2002), each node pings a random peer every round. If no acknowledgment arrives, it asks <em>k</em> other members to ping that peer for it. That's an <strong>indirect probe</strong>. It marks the peer as suspect only if none of them get through.</p>
<p>Nodes pass the suspicion to one another by gossip. If the suspect is alive, it can refute it. This filters out problems with the observer's own link and keeps the work per node constant as the cluster grows.</p>
<p>HashiCorp's memberlist library, which Consul and Serf use, implements SWIM with its <strong>Lifeguard</strong> extensions. These make a node slower to accuse others when it's struggling itself.</p>`,
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>"Design failure detection for a 5,000-node cluster." Interviewers want to know how you'll spot failures at scale without making an outage worse. A good answer goes like this. Use heartbeats or probes and set timeouts from measured tail percentiles, not averages. Ideally, adapt the timeout for each peer with φ accrual.</p>
<p>Mark a node <em>suspect</em> before calling it <em>dead</em>. Use indirect probes or several independent observers so one bad link can't condemn a healthy node. Spread the news by gossip, as in SWIM, so no single monitor has to watch 5,000 nodes. Limit how fast recovery kicks in.</p>
<p>Then name the hard parts. A gray failure can pass health checks while failing real requests. And declaring a node dead doesn't stop it from acting. That's why we need fencing tokens, which come later in the chapter.</p>`,
        },
        {
          type: "quiz",
          q: "Your p99.9 round-trip time is 80 ms, but during nightly batch jobs it reaches 900 ms. You set the failure-detection timeout to 200 ms. What happens at night?",
          options: [
            "Nothing: timeouts only fire when a node crashes",
            "Healthy nodes get declared dead. Failover shifts their work to other nodes, which slow down too. Failures can spread.",
            "TCP fails because packets are dropped",
            "Only the batch job slows down",
          ],
          answer: 1,
          explain: `A timeout tells you a reply is late, not that a node has crashed, so the tempting answer A is wrong. At night the tail latency is well over 200 ms, so healthy nodes get declared dead. Shifting their work makes the remaining nodes even slower, as in AWS's 2011 re-mirroring storm. C mistakes a dropped packet for a failed connection: TCP resends the packet, which adds delay. D misses that the batch jobs share the network with everything else.`,
        },
      ],
    },
    // ------------------------------------------------------------------ 4
    {
      id: "two-clocks",
      title: "Two clocks, two different questions",
      kicker: "Unreliable clocks",
      concepts: ["monotonic-vs-time-of-day-clocks", "clock-skew-ntp-drift", "leap-second-smearing"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>If you use the clock on the wall as a stopwatch, resetting that clock can make it look like you finished before you started. Use a stopwatch to measure a wait and a wall clock to record when something happened.</p>` },
        {
          type: "problem",
          html: `<p>Programs ask two different questions about time. <em>How long did this take?</em> Think timeouts, latency percentiles, cache expiry and rate limits. <em>When did this happen?</em> Think log timestamps, <code>created_at</code> columns and certificate expiry dates. It's tempting to use the wall clock for both: <code>System.currentTimeMillis()</code>, <code>time.Now()</code>, <code>Date.now()</code>.</p>
<p>That works until the clock does something real time doesn't. The Network Time Protocol (NTP) might notice it's 800 ms fast and set it back. A leap second can make it repeat a second. Then "now minus start" can give a negative duration or be wildly off.</p>
<p>A timeout fires instantly or never. A rate limiter lets a burst through. Code that assumes elapsed time is positive can crash, as part of Cloudflare's DNS service did on January 1, 2017. Even without jumps, the quartz crystals in two machines tick at slightly different rates. The machines never quite agree on the time.</p>`,
        },
        {
          type: "idea",
          html: `<p>Measure how long something took with a <strong>monotonic clock</strong>, which doesn't jump. Record when something happened with the <strong>time-of-day clock</strong>. Those readings only roughly agree across machines, and they can jump.</p>`,
        },
        {
          type: "text",
          html: `<p>Each computer has its own clock hardware, usually a <strong>quartz crystal oscillator</strong>. No two crystals run at exactly the same rate. NTP keeps machines roughly in agreement by adjusting each computer's clock based on reports from a group of servers. Those servers get their time from more accurate sources such as GPS receivers.</p>
<p>Operating systems expose the hardware through two kinds of clock. <strong>Time-of-day clocks</strong>, or wall clocks, return the current date and time. They usually count seconds or milliseconds from the <strong>epoch</strong>, midnight UTC on January 1, 1970, in the Gregorian calendar. They don't count leap seconds. On Linux, that's <code>clock_gettime(CLOCK_REALTIME)</code>. In Java, it's <code>System.currentTimeMillis()</code>.</p>
<p>NTP tries to make timestamps from different machines mean the same thing. If the local clock runs too far ahead of the NTP server, it may be reset and appear to jump backwards. Between jumps and leap seconds, wall clocks don't work for measuring elapsed time. Some systems also had coarse resolution: older Windows clocks advanced in steps of about 10 ms.</p>
<p><strong>Monotonic clocks</strong> are guaranteed to move forward, never backward. On Linux, that's <code>clock_gettime(CLOCK_MONOTONIC)</code>. In Java, it's <code>System.nanoTime()</code>. The absolute reading might be time since boot, but the value on its own means nothing. You can only subtract two readings taken on the same machine. Comparing readings from different computers tells you nothing.</p>
<p>NTP can still adjust a monotonic clock by <strong>slewing</strong>: it speeds up or slows down the clock by up to 0.05% without making it jump. Resolution is usually microseconds or better. A server with several CPU sockets may have a separate timer per CPU, and the timers may disagree. The operating system compensates, but it's wise not to lean too hard on the guarantee.</p>
<p>Use the monotonic clock for durations. It doesn't need machines to agree on the time, so it works even in a distributed system. On Linux, <code>CLOCK_MONOTONIC</code> stops while the machine is suspended. <code>CLOCK_BOOTTIME</code> keeps counting. That matters more for laptops and phones than for servers.</p>`,
        },
        {
          type: "table",
          title: "The two clocks side by side",
          headers: ["", "Time-of-day (wall clock)", "Monotonic clock"],
          rows: [
            ["Answers", "\"When did it happen?\"", "\"How long did it take?\""],
            ["Example APIs", "<code>CLOCK_REALTIME</code>, Java's <code>System.currentTimeMillis()</code>, Python's <code>time.time()</code>", "<code>CLOCK_MONOTONIC</code>, Java's <code>System.nanoTime()</code>, Python's <code>time.monotonic()</code>"],
            ["Can it jump?", "Yes, forward or backward, because of NTP steps, leap seconds or manual changes", "Never backward. NTP can adjust its speed by up to 0.05%."],
            ["Can you compare readings across machines?", "Roughly. Expect the readings to differ by milliseconds, sometimes seconds.", "No. The clock can count from an arbitrary point, like when the machine booted."],
            ["Use it for", "Timestamps for people and logs, and expiry dates", "Timeouts, latencies and rate limits"],
          ],
        },
        {
          type: "code",
          lang: "java",
          title: "Measuring elapsed time",
          code: `// WRONG: measures a duration with the time-of-day clock
long start = System.currentTimeMillis();
doWork();
long elapsedMs = System.currentTimeMillis() - start;
// If NTP steps the clock back 800 ms during doWork(),
// elapsedMs comes out too small, possibly negative.
// A step forward inflates it instead.

// RIGHT: measures a duration with the monotonic clock
long t0 = System.nanoTime();
doWork();
long elapsedNs = System.nanoTime() - t0;
// Unaffected by NTP steps and leap seconds.
// nanoTime()'s absolute value means nothing: only differences
// taken within the same JVM are meaningful. Never store it,
// and never compare values from two machines.`,
        },
        {
          type: "diagram",
          title: "Two clocks on one machine",
          svg: `<svg viewBox="0 0 420 312" style="max-width: 560px; margin: 0 auto" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Clock reading plotted against true time: a drifting time-of-day clock that steps back at minute 4 and stalls for a leap second at minute 8, and a smooth monotonic clock whose rate is slewed after minute 4">
  <line x1="44" y1="10" x2="44" y2="200" style="stroke: var(--viz-muted)"/>
  <line x1="44" y1="200" x2="400" y2="200" style="stroke: var(--viz-muted)"/>
  <g style="stroke: var(--viz-muted)">
    <line x1="115.2" y1="200" x2="115.2" y2="205"/><line x1="186.4" y1="200" x2="186.4" y2="205"/><line x1="257.6" y1="200" x2="257.6" y2="205"/><line x1="328.8" y1="200" x2="328.8" y2="205"/><line x1="400" y1="200" x2="400" y2="205"/>
  </g>
  <g font-size="12" text-anchor="middle" style="fill: var(--viz-muted)">
    <text x="44" y="218">0</text><text x="115.2" y="218">2</text><text x="186.4" y="218">4</text><text x="257.6" y="218">6</text><text x="328.8" y="218">8</text><text x="400" y="218">10</text>
    <text x="222" y="236">true time (minutes; not to scale)</text>
    <text transform="translate(28,105) rotate(-90)">clock reading</text>
  </g>
  <line x1="44" y1="184.1" x2="400" y2="49" stroke-width="1.5" stroke-dasharray="6 5" style="stroke: var(--viz-muted)"/>
  <polyline points="44,163.4 186.4,102.2 400,21.1" stroke-width="2.5" style="fill: none; stroke: var(--viz-c2)"/>
  <polyline points="44,179.3 186.4,118.1 186.4,130.1 328.8,68.8 346.2,68.8 400,45.6" stroke-width="2.5" stroke-linejoin="round" style="fill: none; stroke: var(--viz-c3)"/>
  <line x1="186.4" y1="118.1" x2="186.4" y2="130.1" stroke-width="3.5" style="stroke: var(--viz-bad)"/>
  <line x1="328.8" y1="68.8" x2="346.2" y2="68.8" stroke-width="3.5" style="stroke: var(--viz-warn)"/>
  <text x="80" y="58" font-size="12">NTP slews its rate,</text>
  <text x="80" y="72" font-size="12">never jumps it</text>
  <line x1="196" y1="76" x2="203" y2="90" style="stroke: var(--viz-muted)"/>
  <line x1="190" y1="133" x2="202" y2="148" style="stroke: var(--viz-muted)"/>
  <text x="204" y="162" font-size="12" style="fill: var(--viz-bad)">NTP step: the clock</text>
  <text x="204" y="176" font-size="12" style="fill: var(--viz-bad)">jumps back 0.8 s</text>
  <line x1="338" y1="73" x2="352" y2="111" style="stroke: var(--viz-muted)"/>
  <text x="410" y="124" font-size="12" text-anchor="end" style="fill: var(--viz-warn)">23:59:60 leap second:</text>
  <text x="410" y="138" font-size="12" text-anchor="end" style="fill: var(--viz-warn)">a second repeats or stalls</text>
  <line x1="20" y1="257" x2="38" y2="257" stroke-width="3" style="stroke: var(--viz-c2)"/>
  <text x="46" y="261" font-size="13"><tspan font-weight="700">monotonic clock</tspan><tspan style="fill: var(--viz-muted)">: how long did it take?</tspan></text>
  <line x1="20" y1="280" x2="38" y2="280" stroke-width="3" style="stroke: var(--viz-c3)"/>
  <text x="46" y="284" font-size="13"><tspan font-weight="700">time-of-day clock</tspan><tspan style="fill: var(--viz-muted)">: when did it happen?</tspan></text>
  <line x1="20" y1="303" x2="38" y2="303" stroke-width="1.5" stroke-dasharray="4 3" style="stroke: var(--viz-muted)"/>
  <text x="46" y="307" font-size="13">true time</text>
</svg>`,
          caption: `The diagram exaggerates the errors. Both clocks use the same drifting crystal. NTP sets the time-of-day clock (amber) back, and a leap second makes it stall. That's why subtracting two of its readings can give nonsense. The monotonic clock (cyan) starts at an arbitrary value and only ever has its rate adjusted. Differences between its readings stay trustworthy.`,
        },
        {
          type: "text",
          html: `<h3>How far off can a clock be?</h3>
<p>Further than most people assume. Temperature is one thing that affects how fast or slow a quartz clock runs. Google assumes a drift of up to <strong>200 parts per million</strong> for its servers. That's about 6 ms of error if you resynchronize every 30 seconds. Do it once a day and it can be about 17 seconds (200 × 10<sup>−6</sup> × 86,400 s ≈ 17.3 s). Synchronization can go wrong too:</p>
<ul>
<li>If the local clock disagrees too much with the server, NTP may refuse to synchronize. Or it can reset the clock abruptly, so apps see time jump forward or backward.</li>
<li>A node accidentally firewalled off from its NTP servers can drift for a long time before anyone notices.</li>
<li>Network delay limits NTP's accuracy. In one experiment cited in the book, synchronization over the internet was off by at least about 35 ms. With congestion, the error sometimes shot up to about a second.</li>
<li>Some NTP servers report times that are hours off. Clients query several servers and ignore outliers. Even so, they're relying on strangers' servers to get the time right.</li>
<li><strong>Leap seconds</strong> make a minute 59 or 61 seconds long. Software that expects a 60-second minute has repeatedly gotten this wrong. The cleanest fix is a <strong>leap smear</strong>. An NTP server reports slightly wrong time on purpose, spreading the extra second over a whole day. No clock using it shows 23:59:60. Not all servers smear, and mixing sources that do and don't makes clocks disagree by up to a second.</li>
<li>A <strong>virtual machine</strong> uses a virtual hardware clock. If another VM takes the CPU core for tens of milliseconds, the first VM pauses. To the application, the clock suddenly jumps forward.</li>
<li>On phones or embedded devices you don't control, the clock may be wrong on purpose. For example, players change the date to get around time limits in games. Never trust a client's clock for anything important.</li>
</ul>
<p>You can get high accuracy if you're willing to pay for it. The European MiFID II regulation requires high-frequency trading firms to keep clocks within <strong>100 microseconds</strong> of UTC so they can reconstruct market events later. That takes GPS receivers, the <strong>Precision Time Protocol</strong> (PTP), and careful setup and monitoring. Everyone else gets millisecond accuracy on a good day, with no warning if it's worse. The next section shows what that can cost.</p>`,
        },
        {
          type: "callout",
          tone: "mistake",
          title: "Measuring a timeout with the wall clock",
          html: `<p><code>if (System.currentTimeMillis() - lastHeartbeat &gt; 10_000) markDead(peer)</code> looks harmless. But if NTP moves the clock forward a few seconds, every peer is suddenly "dead". Move it back, and a dead peer stays "alive" until the clock catches up.</p>
<p>That's also a risk when timing a GC pause, checking how long a lease has left, or measuring request latency for a p99 dashboard. If you're subtracting timestamps to get a duration, use the monotonic clock. Use wall-clock time for labels people or other machines will read.</p>`,
        },
        {
          type: "realworld",
          items: [
            {
              org: "Cloudflare",
              year: "2017",
              tag: "leap second",
              html: `During the leap second at the start of January 1, 2017, some DNS lookups failed at Cloudflare. Its Go-based DNS service (RRDNS) subtracted two wall-clock readings and passed the negative result to <code>rand.Int63n</code>, which panicked. Go didn't have a monotonic clock API then, so the patch kept negative durations away from the code that picks an upstream resolver. The 2012 leap second hit through a Linux kernel bug instead, a correlated fault covered in <a href="#/ch1/learn/fault-types">Chapter 1</a>.`,
            },
            {
              org: "Google",
              tag: "leap smear",
              html: `Google spreads each leap second evenly over 24 hours, from noon to noon UTC. Its servers never see 23:59:60, and its public NTP service reports the same smeared time. Other servers may step the clock instead, so Google advises clients not to mix NTP sources that smear with ones that don't.`,
            },
          ],
        },
        {
          type: "callout",
          tone: "modern",
          html: `<p>In August 2017, Go 1.9 made <code>time.Now()</code> record a monotonic reading alongside the wall time. That lets <code>time.Since</code> and <code>Sub</code> measure elapsed time correctly even if the wall clock jumps. Bugs like Cloudflare's helped prompt the change.</p>
<p>In November 2022, the General Conference on Weights and Measures (CGPM) decided to let UT1 and UTC differ by more than one second. That change will come by or before 2035 and effectively ends new leap seconds. Until then, they can still happen.</p>
<p>Meta has described rolling out PTP across its datacenters. In 2023, AWS began offering microsecond-accurate time on supported EC2 instances through the Amazon Time Sync Service.</p>`,
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>In a code review, an interviewer might show a timeout, retry backoff or request latency measured using the wall clock. That could be <code>System.currentTimeMillis()</code>, <code>Date.now()</code> or Python's <code>time.time()</code>. They want to know what happens when the clock jumps.</p>
<p>A good answer goes like this. NTP can reset the clock, leap seconds can throw it off, and an operator can change the date. Durations can go negative or look much longer than they were. Timeouts can fire instantly or never, and latency percentiles can be wrong.</p>
<p>Use the monotonic API instead: <code>System.nanoTime()</code>, <code>performance.now()</code> or <code>time.monotonic()</code>. Then add the other half: monotonic readings mean nothing across machines, so never store them or compare them between nodes.</p>`,
        },
        {
          type: "quiz",
          q: "Which use of a clock is safe?",
          options: [
            "Comparing System.nanoTime() values from two servers to decide which request arrived first",
            "Enforcing a 30-second request timeout by subtracting two System.nanoTime() readings from the same process",
            "Measuring a GC pause using differences of System.currentTimeMillis()",
            "Storing System.nanoTime() as a row's created_at so rows sort by creation time",
          ],
          answer: 1,
          explain: `B uses a monotonic clock to measure time within one process. The raw reading is arbitrary and varies between machines and boots. That makes comparisons across servers (A) and storing readings as timestamps (D) meaningless. C looks like ordinary timing code. But if NTP resets the wall clock during the pause, subtracting readings can give a negative or inflated duration.`,
        },
      ],
    },
    // ------------------------------------------------------------------ 5
    {
      id: "ordering-by-timestamps",
      title: "Timestamps lie unless you know the error bars",
      kicker: "Relying on clocks",
      concepts: ["clock-skew-ntp-drift", "clock-confidence-interval", "physical-vs-logical-clocks", "google-truetime-bounded-uncertainty", "commit-wait"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>If two computers' clocks disagree, an edit you just saved can look older than the one it was meant to replace, and get thrown away. One way to get the order right is to finish saving only after you're sure the recorded time has passed.</p>` },
        {
          type: "problem",
          html: `<p>Sometimes you need to know which of two events happened first on different nodes. <strong>Last-write-wins</strong> (LWW) keeps the conflicting write with the highest timestamp. Cassandra uses it, and Riak has it as an option. Snapshot isolation across partitions needs transaction IDs that show which transaction committed first. It's tempting to stamp each event with the local wall clock.</p>
<p>But with only a few milliseconds of clock skew, meaning the clocks disagree, you can lose data without warning. A later write can get a smaller timestamp even if it depended on the earlier write. Every replica can discard it after the database acknowledged it, without ever raising an error.</p>
<p>One global counter can hand out timestamps without relying on clocks. But as the system grows, that counter becomes a bottleneck and a single point of failure.</p>`,
        },
        {
          type: "idea",
          html: `<p>Think of a clock reading as an <strong>interval</strong>: a range where the true time might fall. You can tell which event came first by time only if the ranges don't overlap. Spanner gets that separation by <strong>waiting out the uncertainty</strong> before a commit becomes visible.</p>`,
        },
        {
          type: "text",
          html: `<h3>How a later write loses</h3>
<p>Take three replicas of key x using last-write-wins. Node 1's clock is <strong>3 ms ahead</strong> of the others, an ordinary amount of NTP skew. Client A writes <code>x = 1</code> through node 1 at a true time of 42.001 s. Node 1's clock stamps it <strong>42.004</strong>. The write replicates to nodes 2 and 3.</p>
<p>Client B reads <code>x = 1</code> from node 3 and increments it. B writes <code>x = 2</code> through node 3 at a true time of 42.003 s. Node 3's accurate clock stamps it <strong>42.003</strong>.</p>
<p>B wrote later and depended on A's write: B read A's value before writing. Yet B got the smaller timestamp. Every replica compares 42.003 with 42.004 and keeps A's value, even node 3. The replicas settle on <code>x = 1</code>, exactly as LWW promises. The increment is gone, and client B was told it succeeded. The book walks through the same scenario. Below, you can bend the clocks yourself.</p>`,
        },
        {
          type: "viz",
          id: "ch8/clock-skew-lww",
          title: "Skewed clocks eat writes",
          caption: `Try the Book example first. Node 1's clock is 3 ms ahead, so A's earlier write gets the larger timestamp. Every replica discards B's increment even though B got an acknowledgment. Drag Node 1's clock back to 0 and x = 2 survives. Set it to +2 ms and the timestamps tie. The node-ID tiebreaker picks the winner, regardless of what happened first. Then pick Lagging writer. Notice that B's retries get discarded until Node 3's clock catches up with A's timestamp.`,
        },
        {
          type: "text",
          html: `<h3>Three ways last-write-wins goes wrong</h3>
<ol>
<li><strong>Writes vanish without an error.</strong> A node with a slow clock can't replace a fast node's write until its clock catches up to the earlier timestamp. Until then, the database acknowledges its writes and retries, then drops them. That's arbitrary data loss.</li>
<li><strong>It can't tell "one after another" from "concurrent".</strong> B's write depended on A's, yet LWW treated it like any competing value. To tell writes that depend on each other from truly concurrent writes, you need to track causality. Chapter 5's <a href="#/ch5/learn/concurrent-writes">version vectors</a> do that.</li>
<li><strong>Timestamps collide.</strong> Two nodes can produce the same timestamp, especially at millisecond resolution. A random number or a node ID then breaks the tie. The pick is arbitrary and can go against causality.</li>
</ol>
<p>Generating timestamps on the client doesn't help. It puts the skewed clock somewhere you have even less control. Better NTP doesn't fix it in general either. LWW would be safe only if the clock error were much smaller than the time between writes that depend on each other. Network round-trip times limit NTP's accuracy and can easily be as long as those gaps. The flaw is that a local clock can be wrong about what's "most recent".</p>
<p>You can also stop asking physical clocks about order. Time-of-day and monotonic clocks are <strong>physical clocks</strong>: they measure elapsed time. <strong>Logical clocks</strong> are counters that advance when events happen. They tell you only about relative order, not the time of day, and clock skew doesn't affect them.</p>
<p>Chapter 9's <strong>Lamport timestamps</strong> put every event in a single order that respects causality, but they can't spot concurrent events. Chapter 5's <strong>version vectors</strong> can.</p>`,
        },
        {
          type: "callout",
          tone: "insight",
          title: "Clock faults are silent",
          html: `<p>A cut cable announces itself: requests fail and alerts fire. A drifting clock doesn't. The system keeps running while writes quietly lose comparisons they should have won. Leases expire early or late, and logs fall out of order.</p>
<p>If your software needs clocks to agree, monitor clock offset on every node. When a node's clock drifts past your limit, treat it as dead and stop sending it writes before it can do damage.</p>`,
        },
        {
          type: "text",
          html: `<h3>A clock reading is really an interval</h3>
<p>A timestamp like 42.003817 looks precise to the microsecond. But say NTP last adjusted the clock over a congested network. The reading could be off by tens of milliseconds, so most of those digits are noise. A <strong>confidence interval</strong>, a range with room for error, is more honest: "The true time is somewhere between 41.993 and 42.013, probably near 42.003."</p>
<p>You can calculate how wide the interval is. For a GPS receiver or atomic clock, the manufacturer gives you an expected error range. With NTP, start with how much the quartz clock could have drifted since its last synchronization. Add the NTP server's own uncertainty and the network round-trip time to that server.</p>
<p>Everyday APIs such as <code>clock_gettime()</code> and <code>System.currentTimeMillis()</code> only return a number. They don't tell you how far off it could be, so systems quietly treat a guess as a fact.</p>`,
        },
        {
          type: "diagram",
          title: "When can you trust timestamp order?",
          svg: `<svg viewBox="0 0 420 256" style="max-width: 560px; margin: 0 auto" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Two pairs of clock-reading intervals on a time axis from 10.0 to 11.0 seconds: disjoint intervals give a certain order, overlapping intervals leave the order unknown">
  <text x="20" y="18" font-size="13" font-weight="700">Disjoint <tspan font-weight="600" style="fill: var(--viz-ok)">· A before B, for certain</tspan></text>
  <rect x="20" y="28" width="152" height="22" rx="4" style="fill: var(--viz-c6-soft); stroke: var(--viz-c6)"/>
  <text x="28" y="44" font-size="12" font-weight="700">A</text>
  <circle cx="96" cy="39" r="5" style="fill: var(--viz-c6); stroke: var(--viz-bg)"/>
  <rect x="248" y="28" width="152" height="22" rx="4" style="fill: var(--viz-c5-soft); stroke: var(--viz-c5)"/>
  <text x="256" y="44" font-size="12" font-weight="700">B</text>
  <circle cx="324" cy="39" r="5" style="fill: var(--viz-c5); stroke: var(--viz-bg)"/>
  <text x="20" y="86" font-size="13" font-weight="700">Overlapping <tspan font-weight="600" style="fill: var(--viz-warn)">· order unknown</tspan></text>
  <rect x="134" y="94" width="114" height="54" rx="4" stroke-dasharray="4 3" style="fill: var(--viz-warn-soft); stroke: var(--viz-warn)"/>
  <rect x="20" y="100" width="228" height="18" rx="4" style="fill: var(--viz-c6-soft); stroke: var(--viz-c6)"/>
  <text x="28" y="113" font-size="12" font-weight="700">A</text>
  <circle cx="134" cy="109" r="5" style="fill: var(--viz-c6); stroke: var(--viz-bg)"/>
  <rect x="134" y="124" width="228" height="18" rx="4" style="fill: var(--viz-c5-soft); stroke: var(--viz-c5)"/>
  <text x="146" y="137" font-size="12" font-weight="700">B</text>
  <circle cx="248" cy="133" r="5" style="fill: var(--viz-c5); stroke: var(--viz-bg)"/>
  <text x="191" y="163" font-size="12" font-weight="600" text-anchor="middle" style="fill: var(--viz-warn)">overlap</text>
  <line x1="20" y1="176" x2="400" y2="176" style="stroke: var(--viz-muted)"/>
  <g style="stroke: var(--viz-muted)">
    <line x1="20" y1="176" x2="20" y2="181"/><line x1="96" y1="176" x2="96" y2="181"/><line x1="172" y1="176" x2="172" y2="181"/><line x1="248" y1="176" x2="248" y2="181"/><line x1="324" y1="176" x2="324" y2="181"/><line x1="400" y1="176" x2="400" y2="181"/>
  </g>
  <g font-size="12" text-anchor="middle" style="fill: var(--viz-muted)">
    <text x="22" y="196">10.0 s</text><text x="96" y="196">10.2</text><text x="172" y="196">10.4</text><text x="248" y="196">10.6</text><text x="324" y="196">10.8</text><text x="398" y="196">11.0 s</text>
  </g>
  <rect x="20" y="214" width="24" height="12" rx="3" style="fill: var(--viz-node); stroke: var(--viz-node-stroke)"/>
  <text x="52" y="224" font-size="12">band: where the true time could be</text>
  <circle cx="32" cy="244" r="5" style="fill: var(--viz-ink); stroke: none"/>
  <text x="52" y="248" font-size="12">dot: the one number clock_gettime() returns</text>
</svg>`,
          caption: `At the top, the intervals don't overlap. A happened before B, whatever the clock errors were. At the bottom, the dots (10.3 and 10.6) suggest A came first. But the intervals overlap, so either event could have come first. An ordinary clock API gives you only the dots.`,
        },
        {
          type: "text",
          html: `<h3>Why anyone wants clock-based order: transaction IDs</h3>
<p>With <strong>snapshot isolation</strong> (Chapter 7), a transaction sees the database as it looked at a particular point. Transaction IDs must keep increasing so the snapshot can tell which writes came before it and are visible. Later writes stay invisible. On one node a counter does the job.</p>
<p>Across partitions and datacenters, making every transaction ask one counter creates a bottleneck and a single point of failure. Separate counters on each node won't do either. The IDs have to respect causality: if transaction B read what A wrote, B needs the larger ID.</p>
<p>Distributed ID generators are a compromise. <strong>Twitter's Snowflake</strong> builds each 64-bit ID from a millisecond timestamp, a worker ID and a per-worker sequence number. Nodes can make IDs independently, and the IDs come out roughly sorted by time. "Roughly" is the catch. The IDs inherit clock skew, so they don't respect causality across machines. Chapter 9 looks at generators like this.</p>
<h3>TrueTime: put the error bars in the API</h3>
<p>Google's <strong>Spanner</strong> keeps track of how far off its clock could be. Its <strong>TrueTime</strong> API gives you a range: <code>TT.now()</code> returns <code>[earliest, latest]</code>. If its stated assumptions hold, the true time lies inside. Call half the range's width <strong>ε</strong> (epsilon).</p>
<p>As in the diagram, if A's <em>latest</em> comes before B's <em>earliest</em>, B definitely happened after A. If the ranges overlap, Spanner can't tell. To give read-write transactions timestamps that match real-time order, Spanner uses <strong>commit wait</strong>:</p>`,
        },
        {
          type: "steps",
          title: "Commit wait, step by step",
          items: [
            `Transaction T1 is ready to commit. Its coordinator calls <code>TT.now()</code> and picks <span class="mono">s1&nbsp;=&nbsp;TT.now().latest</span>. That timestamp can't be earlier than the true time.`,
            `The coordinator <strong>waits</strong> until <code>TT.now().earliest &gt; s1</code>. That's when even the earliest possible time puts s1 in the past. Starting with a range 2ε wide, the wait takes about <strong>2ε</strong>. Paxos replicates the commit during the wait.`,
            `Only then does T1 become visible. The coordinator releases its locks and tells the client it committed.`,
            `Say T2 starts after that, on any node. It picks its timestamp from its own <code>TT.now().latest</code>, which is at least the true time. True time is already past s1. So <span class="mono">s2&nbsp;&gt;&nbsp;s1</span>, wherever T2 runs.`,
          ],
        },
        {
          type: "text",
          html: `<p>The wait turns "my clock is probably right" into a guarantee. It costs about 2ε on every read-write commit, so Google works to keep ε small. Each datacenter has time-master servers with GPS receivers or atomic clocks. Every machine runs a background process, or daemon, that checks those servers.</p>
<p>The book puts Spanner's synchronization at about 7 ms. In the 2012 Spanner paper, ε rises and resets in a sawtooth pattern between roughly 1 and 7 ms. Contacting the time masters accounts for about 1 ms. Over the 30-second polling interval, ε grows by up to another 6 ms at the assumed drift rate of 200 ppm. It averages about 4 ms.</p>
<p>In the sandbox, two transactions run on two nodes. Both clocks are off, but neither node knows by how much. T2 starts only after T1 is visible, as if a user saw T1's confirmation and then acted.</p>`,
        },
        {
          type: "viz",
          id: "ch8/commit-wait",
          title: "TrueTime and commit wait",
          caption: `Try the opening state: commit wait is off and clock errors are at their worst. T2 starts after T1 is visible but gets the smaller timestamp. Its snapshot misses T1. Turn on Commit wait to fix the order at a cost of 2ε of latency. Drag ε to see the cost grow. Then pick Broken clock. Both clocks are off by more than the ε they promise. Even with commit wait on, T2 gets the smaller timestamp again. You can get lucky by dragging the gap long enough to cover the error.`,
        },
        {
          type: "text",
          html: `<p>Commit wait works <em>whatever</em> the actual clock errors are, as long as they stay within ±ε. The node doesn't need to know how far off its clock is. It only needs a bound that holds.</p>
<p>If the real error exceeds ε, the interval no longer contains the true time. The wait ends too early, and the order breaks without warning. That's why Spanner's time daemons assume a conservative drift rate and why Spanner removes machines whose clocks misbehave.</p>
<p>A commit needs Paxos replication anyway, so running it during the wait reduces the added cost. Commit latency still can't go below about 2ε. In 2017, the book described clock-based transaction ordering as an active area of research outside Google. The cards below show what's happened since.</p>`,
        },
        {
          type: "realworld",
          items: [
            {
              org: "Apache Cassandra",
              tag: "LWW per cell",
              html: `Cassandra resolves conflicting writes one cell at a time using timestamps in microseconds. The coordinator can assign the timestamp, or the client can supply it with CQL's <code>USING TIMESTAMP</code>. A fast clock on either side can make its writes beat later ones. The database can silently ignore writes stamped by a slow clock.`,
            },
            {
              org: "Google Spanner",
              year: "OSDI 2012",
              tag: "TrueTime",
              html: `Spanner provides externally consistent (strictly serializable) transactions across continents. TrueTime relies on time masters with GPS receivers or atomic clocks in every datacenter and a time daemon on every machine. Read-write transactions wait roughly 2ε before making their commit visible. Paxos replication runs during that wait.`,
            },
            {
              org: "Twitter Snowflake",
              year: "2010",
              tag: "ID generation",
              html: `Snowflake packs a 41-bit millisecond timestamp, a 10-bit worker ID and a 12-bit sequence number into a 64-bit ID. You can sort IDs from different machines roughly by time, but the order doesn't respect causality. The original implementation refuses to make IDs if its clock moves backward.`,
            },
            {
              org: "CockroachDB",
              tag: "HLC + uncertainty",
              html: `CockroachDB uses hybrid logical clocks with a configurable maximum clock offset of 500 ms by default. If a read finds a value inside its uncertainty window, it restarts at a higher timestamp rather than guessing. A node shuts itself down if its clock drifts too far from the rest of the cluster. Otherwise it could break consistency.`,
            },
          ],
        },
        {
          type: "callout",
          tone: "modern",
          html: `<p>CockroachDB and YugabyteDB use <strong>hybrid logical clocks</strong> (HLC), described by Kulkarni et al. in 2014. An HLC timestamp pairs physical time with a logical counter. It stays close to wall-clock time, never goes backward and respects causality between messages.</p>
<p>Instead of waiting at commit, these databases set a maximum clock offset in their configuration. They restart reads that encounter a value inside the uncertainty window. That's cheaper per commit, but correctness again depends on the clock offset staying within the configured limit.</p>
<p>AWS's open-source <strong>ClockBound</strong> reports a TrueTime-style interval: you get a range that accounts for clock error. AWS's microsecond-accurate time sync makes that interval narrower on supported instances.</p>`,
        },
        {
          type: "compare",
          title: "Three ways to order events across nodes",
          items: [
            {
              title: "Wall-clock timestamps",
              tone: "bad",
              html: `Wall-clock readings are cheap, local and look like real time. But when clocks disagree, a later write can get a smaller timestamp and vanish without an error. Use them for logs and display, not to decide which write wins.`,
            },
            {
              title: "Logical clocks",
              tone: "ok",
              html: `Lamport timestamps and version vectors use counters that follow causality. Clock skew doesn't affect them. They say nothing about real time, so a later event on another node may still get a smaller value if no message links them.`,
            },
            {
              title: "TrueTime + commit wait",
              tone: "info",
              html: `Real-time order across the planet: if T1 finished before T2 started, s1 &lt; s2. Every read-write commit waits about 2ε. GPS and atomic-clock infrastructure keep ε small. The order holds only while clock errors stay within ε.`,
            },
          ],
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>Two prompts come up often. First: "Users say their edits sometimes don't save, but we never see errors." On a last-write-wins store, interviewers want to hear how a successful write can disappear. A good answer goes like this. Suspect clock skew between coordinators. A later write can get a smaller timestamp, so the database acknowledges it but keeps the older value.</p>
<p>Start by alerting on clock offset. Where losing an update matters, stop using LWW. Use conditional writes such as Cassandra's lightweight transactions, version vectors with merges, or CRDTs. Stronger still, route writes that depend on each other through one leader.</p>
<p>Second: "How does Spanner get externally consistent transactions across continents?" Here the interviewer wants to know why waiting makes the order hold. TrueTime returns an interval, and Spanner picks s = TT.now().latest. It acknowledges the commit only after TT.now().earliest &gt; s, a wait of about 2ε that overlaps with Paxos. That works only while every clock's error stays within ε.</p>`,
        },
        {
          type: "quiz",
          q: "Spanner's uncertainty ε is 5 ms. T1 commits on a node in Iowa. T2 starts on a node in Belgium 1 ms after the acknowledgment for T1. Why must T2 get a larger timestamp?",
          options: [
            "Atomic clocks keep all Spanner servers perfectly synchronized",
            "T1 was acknowledged only after true time had passed its timestamp. Any node's TT.now().latest is at least the true time, so T2's timestamp must be larger",
            "T2 asks T1's node for its latest timestamp before starting",
            "The Paxos leader in Iowa assigns all timestamps in order",
          ],
          answer: 1,
          explain: `Commit wait is what makes B true. T1 takes its timestamp from TT.now().latest at commit time. It isn't acknowledged until TT.now().earliest passes s1, so true time is already later than s1. Every node's interval contains the true time. T2 takes its own TT.now().latest, which must be larger than s1 wherever it runs. A is tempting, but GPS and atomic clocks make ε small, not zero. That's why you still need to wait. T2 doesn't ask T1's node, as C suggests. D is wrong because Paxos orders writes within one replica group, and T2 may use entirely different groups. This only holds while every clock's error stays within ε.`,
        },
      ],
    },
  ],
});
