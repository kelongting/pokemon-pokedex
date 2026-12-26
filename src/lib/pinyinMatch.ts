/**
 * 轻量零依赖离线中文拼音引擎（面向宝可梦图鉴全站搜索优化）。
 *
 * 特点：
 * - 覆盖全部 1,025 只宝可梦中文名、292 形态名、318 特性名、935 招式名（含别名）、
 *   训练家名、高频导航功能词及中文社区俗称/港台旧译用字（100% 覆盖率，零第三方依赖）。
 * - 针对宝可梦语境精准校对高频多音字（暴/重/长/乐/绿/血/单/传/藏/调/行/角/壳/露/落/奇/强/切/曲/弹/系/爪等），
 *   同时提供词组级消歧（如“子弹拳”vs“弹跳”、“三重攻击”vs“重泥挽马”、“成长”vs“长毛巨魔”）
 *   与检索期备选读音兼容（如 lv/lu、nv/nu、威吓 wh/wx、藏玛然特 cmrt/zmrt）。
 */

const PINYIN_GROUPS: Readonly<Record<string, string>> = {
  a: '阿',
  ai: '哀哎埃愛爱艾',
  an: '安按暗',
  ao: '傲奥奧獒螯',
  ba: '八叭巴拔爸芭霸',
  bai: '柏白百败',
  ban: '伴半坂扮拌搬斑板班瓣绊般',
  bang: '帮梆棒磅绑膀邦',
  bao: '保包堡報孢宝寶报抱暴爆胞苞豹雹飽饱',
  bei: '倍北备悖悲背蓓貝贝辈',
  ben: '奔本笨',
  beng: '崩泵',
  bi: '壁币幣彼必比毕痹碧笔臂蔽避閉闭鼻',
  bian: '变蝙變辫边邊鞭',
  biao: '标標表镖',
  bie: '别',
  bin: '宾繽缤',
  bing: '兵冰',
  bo: '伯勃博拨搏波玻脖薄',
  bu: '不布怖捕步',
  cai: '彩才猜菜裁财踩采',
  can: '燦灿',
  cang: '沧苍蒼藏',
  cao: '操糙草',
  ce: '测',
  ceng: '层蹭',
  cha: '叉嚓察差查茶',
  chan: '纏缠蝉蟾颤',
  chang: '唱场場常長长',
  chao: '吵巢朝潮炒超',
  che: '車车',
  chen: '塵尘晨沉',
  cheng: '乘城惩懲成撑橙秤稱称',
  chi: '匙吃持池炽熾翅赤迟齒齿',
  chong: '充冲寵沖虫蟲衝铳',
  chou: '丑仇臭醜',
  chu: '储出刍初处楚础礎處蜍触觸除雏',
  chuan: '串传傳穿',
  chuang: '创創床',
  chui: '吹垂槌錘锤',
  chun: '唇春椿纯',
  ci: '刺慈次磁词雌',
  cong: '丛从叢囱葱蔥',
  cu: '粗蹴',
  cuan: '竄窜',
  cui: '催翠',
  cun: '存',
  cuo: '錯错',
  da: '大打搭达達',
  dai: '代呆岱带待怠戴歹殆袋',
  dan: '丹单單弹弾彈担氮胆膽蛋诞',
  dang: '党当挡擋档當盪荡铛',
  dao: '倒刀到导導岛捣盗盜祷禱稻蹈道',
  de: '得德的',
  deng: '灯燈登瞪等',
  di: '低地堤帝底弟抵敌敵滴笛第蒂迪递',
  dian: '垫殿点电電颠點',
  diao: '掉碉調调雕',
  die: '叠喋碟蝶',
  ding: '丁定钉頂顶鼎',
  diu: '丟丢',
  dong: '东冬冻凍动動咚洞',
  dou: '斗蚪豆鬥',
  du: '嘟堵妒度杜毒渡独笃肚读赌都',
  duan: '断斷段锻',
  dui: '对對队隊',
  dun: '吨盾蹲遁钝顿',
  duo: '多夺奪惰朵舵跺躲铎',
  e: '厄噩恶惡蛾額顎颚饿鱷鳄鵝鹅',
  en: '恩',
  er: '二儿尔而耳',
  fa: '发法發罚罰髮',
  fan: '凡反烦煩番翻返飯饭',
  fang: '仿坊放方肪芳防',
  fei: '吠沸狒绯肥費费霏非飛飞',
  fen: '份分奋愤憤焚粉紛纷',
  feng: '丰凤奉封枫疯瘋縫缝蜂逢鋒锋風风鳳',
  fo: '佛',
  fu: '伏俯咐复夫妇富幅弗抚拂斧服浮父福符縛肤腐腹膚芙蝠袱負负輻辅附',
  ga: '嘎',
  gai: '盖',
  gan: '乾干幹感敢杆橄甘',
  gang: '刚剛缸鋼钢',
  gao: '高',
  ge: '个割哥嗝戈格歌葛隔鸽',
  gei: '給给',
  gen: '根跟',
  geng: '更耕耿',
  gong: '公共功宫工弓攻蚣',
  gou: '勾够狗钩',
  gu: '估古咕固孤故菇蛊蠱骨鼓',
  gua: '刮呱瓜',
  guai: '乖怪',
  guan: '关冠棺管罐觀贯關馆',
  guang: '光广廣桄',
  gui: '帰归桂歸規诡貴贵跪鬼龜龟',
  gun: '棍滚滾',
  guo: '国國果聒裹过過',
  ha: '哈蛤',
  hai: '害海',
  han: '含喊寒憨鼾',
  hao: '号嗥嚎好浩耗號豪',
  he: '何合和喝核河荷賀贺赫鶴鹤',
  hei: '黑',
  hen: '恨狠',
  heng: '哼恒横',
  hong: '紅红虹轟轰',
  hou: '厚后吼後猴',
  hu: '互呼唬壶戽护狐瑚胡虎蝴護',
  hua: '化华哗滑猾画畫花華話话',
  huai: '坏壞怀',
  huan: '唤幻换換欢歡焕环環緩缓还還',
  huang: '凰徨慌晃皇蝗黃黄',
  hui: '会喙回彗恢悔惠慧挥揮會毀毁汇灰绘荟輝辉迴',
  hun: '昏混魂',
  huo: '伙惑活火祸穫获豁霍',
  ji: '几击及吉圾基姬季寂寄己急戟技擊机极棘極機汲激疾級级羁肌脊蒺蓟記计记迹集雞飢鸡',
  jia: '伽佳假加嘉夹家珈甲迦頰颊駕驾',
  jian: '健减剑剪劍坚堅奸尖建捡检檢毽渐溅濺監简箭簡肩舰艦茧荐見见践鉴鑑間间',
  jiang: '匠将浆漿降',
  jiao: '交叫娇搅教椒焦狡绞脚腳角酵',
  jie: '借姐戒捷接杰桔洁潔界結结节街解',
  jin: '劲尽巾浸燼盡禁筋紧緊近进進金',
  jing: '井京净境惊景晶淨睛競精經茎荆警鏡镜阱静靜颈驚鯨鲸',
  jiu: '久九旧究纠酒',
  ju: '俱具剧劇居巨惧据橘炬狙聚舉菊锯颶飓驹',
  juan: '卷娟捲眷',
  jue: '决掘決絕绝觉',
  jun: '军君菌骏',
  ka: '卡',
  kai: '凯开慨鎧铠開',
  kan: '看砍',
  kang: '抗',
  kao: '烤考',
  ke: '克可壳客柯殼渴瞌科蝌課顆颗',
  ken: '啃肯',
  keng: '坑',
  kong: '孔恐控空',
  kou: '口叩寇扣',
  ku: '哭库枯窟苦酷骷',
  kua: '夸誇',
  kuai: '块快',
  kuan: '宽款',
  kuang: '狂矿礦',
  kui: '傀盔葵魁',
  kun: '捆昆',
  kuo: '擴阔',
  la: '啦喇垃拉菈蜡辣',
  lai: '來来莱赖',
  lan: '兰岚嵐懒拦栏榄澜瀾烂爛篮蓝藍览',
  lang: '廊朗榔浪狼螂郎',
  lao: '佬老',
  le: '乐了勒樂',
  lei: '儡垒擂泪磊肋蕾镭雷類类',
  leng: '冷棱',
  li: '丽俐利力励历厘李栗梨沥狸理璃砺砾礫礼离立笠粒莉藜裏裡里離雳鲤麗',
  lian: '恋炼煉練练联脸臉莲连連鏈鐮链镰',
  liang: '两亮凉椋良量',
  liao: '疗療',
  lie: '列劣烈猎獵裂',
  lin: '临林琳磷臨鱗鳞麟',
  ling: '令灵菱铃零靈領领',
  liu: '六柳流浏溜琉留',
  long: '笼籠隆龍龙',
  lu: '卢录戮炉爐芦路陆露魯鲁鲈鹿',
  luan: '乱亂卵',
  lun: '伦論輪轮',
  luo: '洛罗羅萝落螺',
  lv: '律旅滤綠绿铝驢驴',
  ma: '嘛玛蟆馬马麻',
  mai: '埋脈脉賣卖',
  man: '幔慢曼满滿漫蔓蛮蠻鳗',
  mang: '氓芒莽蟒',
  mao: '帽毛猫矛茂貓锚',
  mei: '妹梅沒没煤美魅',
  men: '門门',
  meng: '夢梦猛萌蒙虻',
  mi: '咪密秘米蜜謎谜迷',
  mian: '免棉眠綿绵面麵',
  miao: '喵妙描苗',
  mie: '咩滅灭',
  min: '敏民黾',
  ming: '冥命明鳴鸣',
  miu: '谬',
  mo: '墨抹摩末模沫漠磨茉莫蘑貘魔默',
  mou: '哞谋',
  mu: '墓姆幕木母牡目睦穆',
  na: '娜拿納纳那',
  nai: '乃奈奶耐',
  nan: '南难難男',
  nang: '囊',
  nao: '恼挠瑙脑腦闹鬧',
  nei: '内',
  nen: '嫩',
  neng: '能',
  ni: '你妮尼拟擬泥逆霓',
  nian: '年念鲶黏',
  niao: '尿鳥鸟',
  nie: '捏聂',
  nin: '您',
  ning: '凝宁拧',
  niu: '妞牛狃纽',
  nong: '农弄浓濃農',
  nu: '努怒',
  nuan: '暖',
  nuo: '糯诺',
  nv: '女',
  ou: '偶欧歐鸥',
  pa: '啪帕怕扒爬琶',
  pai: '拍排派牌',
  pan: '判攀盘盤磐蹒',
  pang: '庞彷胖螃',
  pao: '咆抛拋泡炮砲跑',
  pei: '培裴配',
  pen: '喷噴盆',
  peng: '捧椪砰碰膨蓬',
  pi: '劈枇琵皮脾霹',
  pian: '片骗',
  piao: '漂瓢飄飘',
  pin: '拼频',
  ping: '屏平苹萍蘋评',
  po: '婆泼潑破迫',
  pu: '仆噗扑普朴瀑璞',
  qi: '七乞企启器奇弃旗栖棲欺气氣汽漆琦琪砌祈起騎骑鳍麒齊齐',
  qia: '恰洽',
  qian: '前千欠浅淺潛潜牵牽茜譴谴迁钳',
  qiang: '墙強强抢枪腔蔷',
  qiao: '巧悄敲桥锹鞘',
  qie: '切怯窃',
  qin: '亲琴禽親',
  qing: '倾庆情慶擎晴清蜻請请輕轻青',
  qiong: '琼瓊穹',
  qiu: '丘囚求球秋蚯酋鳅',
  qu: '区區去取屈曲趨躯軀驅驱',
  quan: '全圈拳權权犬蜷',
  que: '确雀',
  qun: '群裙',
  ran: '然燃',
  rang: '讓让',
  rao: '扰擾繞绕饶',
  re: '热熱',
  ren: '人仁刃壬忍認认',
  reng: '扔',
  ri: '日',
  rong: '容溶熔绒茸蓉蝾融蠑',
  rou: '柔肉',
  ru: '入如',
  ruan: '软',
  rui: '睿銳锐',
  run: '润潤',
  ruo: '弱若',
  sa: '撒灑萨',
  sai: '塞賽赛鳃',
  san: '三伞',
  sao: '扫掃搔騷骚',
  se: '涩色',
  sen: '森',
  sha: '傻杀殺沙砂莎鲨',
  shai: '筛',
  shan: '山扇栅煽珊跚閃闪',
  shang: '上伤傷賞赏',
  shao: '勺哨少烧燒蛸',
  she: '射捨舌舍蛇設设',
  shen: '参审深神绅身',
  sheng: '勝升圣声昇生盛绳聖聲胜',
  shi: '世使侍势勢十史噬士失始实师式拾施时時湿濕狮獅石示蚀蝕視视試誓識识试适释食饰',
  shou: '兽受守寿手收狩獸首',
  shu: '属数數术束树殊熟術輸输鼠',
  shua: '刷耍',
  shuai: '摔甩蟀衰',
  shuang: '双爽雙霜',
  shui: '水睡誰谁',
  shun: '瞬順顺',
  shuo: '朔說说',
  si: '丝似司嘶四思撕斯死私絲',
  song: '松菘送鬆',
  sou: '搜',
  su: '甦素肃苏蘇速',
  suan: '算蒜酸',
  sui: '碎随隨',
  sun: '隼',
  suo: '梭索縮缩蓑鎖锁',
  ta: '他塔挞榻牠獭踏',
  tai: '台太态態汰泰',
  tan: '叹坦探炭癱談谈贪',
  tang: '堂汤湯烫糖螳',
  tao: '桃涛淘滔濤讨逃',
  te: '特',
  teng: '腾藤',
  ti: '体啼嚏提替梯涕踢蹄題题',
  tian: '填天甜田舔',
  tiao: '挑条條跳',
  tie: '贴鐵铁',
  ting: '停听庭挺聽蜓',
  tong: '同桐桶痛瞳童統统通銅铜',
  tou: '偷头投透頭',
  tu: '兔吐图圖土徒涂秃突途',
  tuan: '团',
  tui: '推腿蜕退',
  tun: '吞豚',
  tuo: '托拖脱陀驼鸵',
  wa: '娃挖瓦蛙',
  wai: '外',
  wan: '万丸婉完弯挽玩腕萬顽',
  wang: '亡往忘望汪王網网',
  wei: '为伟伪位卫危味唯围威尾微未猬畏維维胃薇衛違违',
  wen: '吻文温溫穩稳纹蚊问問',
  weng: '嗡翁',
  wo: '我握涡渦蜗',
  wu: '乌五午吾悟无梧武污烏無物舞芜蜈誤误雾霧鹉',
  xi: '习吸喜夕嬉希席息戏戲析汐洗犀犧系細细膝蜥蟋袭襲西',
  xia: '下侠匣吓嚇夏虾霞',
  xian: '仙先咸宪弦掀暹獻现線线贤限险陷顯显鮮鲜',
  xiang: '享像向响想橡相箱翔詳详象響香',
  xiao: '哮啸嘯嚣小效晓枭梟消硝笑霄',
  xie: '写协卸械歇泄泻蝎蟹謝谢邪',
  xin: '信心新衅辛',
  xing: '型幸形性星杏猩興兴行醒',
  xiong: '兄凶熊胸雄',
  xiu: '休修嗅朽绣羞',
  xu: '序旭絮續续蓄虚许须',
  xuan: '悬旋漩玄眩絢绚选選',
  xue: '学穴血雪鳕',
  xun: '寻巡循训讯询迅驯',
  ya: '丫亚亞压呀哑壓崖押牙芽雅鴉鴨鸦鸭',
  yan: '严厌嚴岩延演炎烟焉焰煙燕盐眼研腌艳言雁顏颜魇鹽鼹',
  yang: '仰佯扬样樣洋漾痒羊阳陽',
  yao: '咬妖搖摇耀药藥要謠遙遥钥',
  ye: '也叶夜椰液爷耶葉野页',
  yi: '一义亿以伊异役忆意抑易毅異疫移翼艺蚁蜴衣遺遗颐',
  yin: '印因引蚓銀银阴陰隐音飲饮',
  ying: '婴应影映樱盈硬英荧萤蝇贏赢迎鷹鹦鹰',
  yong: '勇咏拥擁永泳涌湧用蛹',
  you: '优又友幼幽悠有油游由右誘诱遊鱿鼬',
  yu: '与于域宇屿御愈欲浴淤狱獄玉瑜癒禦竽羽育語语遇郁雨預预餘余馭驭魚鱼',
  yuan: '元冤原员园圆圓怨愿援淵渊源猿缘螈远遠願',
  yue: '月約约越跃躍钺',
  yun: '云晕运運陨雲',
  za: '杂雜',
  zai: '仔再在栽灾載载',
  zan: '赞',
  zang: '髒脏',
  zao: '噪早灶燥藻躁造',
  ze: '泽澤',
  zei: '贼',
  zeng: '增憎',
  zha: '扎榨炸诈闸',
  zhai: '摘',
  zhan: '战戰斩斬粘绽',
  zhang: '张掌杖章胀蟑障',
  zhao: '兆召找招沼照爪罩',
  zhe: '哲折着者褶辙這这遮',
  zhen: '侦偵振枕榛珍真針鎮针阵陣震',
  zheng: '争征挣整正筝蒸證证',
  zhi: '之值制只志指掷擲支智枝植止汁治炙直知秩稚織纸织置脂至致蜘質质隻雉',
  zhong: '中众忠种種終终重钟',
  zhou: '咒宙昼胄週周',
  zhu: '主住助嘱朱柱烛燭猪珠祝竹竺蛀蛛誅诛豬逐',
  zhua: '抓',
  zhuan: '专專转轉',
  zhuang: '壮壯庄撞桩状莊装裝',
  zhui: '坠墜追锥',
  zhun: '准',
  zhuo: '啄拙捉桌浊濁灼茁著',
  zi: '兹姿子字梓渍滋紫自資资',
  zong: '總总纵鬃',
  zou: '揍走',
  zu: '族祖组詛诅足',
  zuan: '鑽钻',
  zui: '嘴最',
  zun: '尊',
  zuo: '作坐座左',
}

/**
 * 宝可梦语境词组级多音字消歧表（按最长词优先匹配）。
 * 保证 `toPinyinInitials` / `toPinyinFull` 输出严格符合宝可梦语境的规范读音。
 */
const POLYPHONE_PHRASES: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['海神庄严交响乐', ['hai', 'shen', 'zhuang', 'yan', 'jiao', 'xiang', 'yue']],
  ['海神莊严交响乐', ['hai', 'shen', 'zhuang', 'yan', 'jiao', 'xiang', 'yue']],
  ['猫鼬探长', ['mao', 'you', 'tan', 'zhang']],
  ['交响乐', ['jiao', 'xiang', 'yue']],
  ['千重涛', ['qian', 'chong', 'tao']],
  ['三重', ['san', 'chong']],
  ['双重', ['shuang', 'chong']],
  ['多重', ['duo', 'chong']],
  ['重复', ['chong', 'fu']],
  ['重生', ['chong', 'sheng']],
  ['成长', ['cheng', 'zhang']],
  ['生长', ['sheng', 'zhang']],
  ['探长', ['tan', 'zhang']],
  ['馆长', ['guan', 'zhang']],
  ['队长', ['dui', 'zhang']],
  ['音乐', ['yin', 'yue']],
  ['乐曲', ['yue', 'qu']],
  ['弹跳', ['tan', 'tiao']],
  ['弹指', ['tan', 'zhi']],
  ['反弹', ['fan', 'tan']],
  ['弹簧', ['tan', 'huang']],
  ['弹力', ['tan', 'li']],
  ['弹射', ['tan', 'she']],
  ['调皮', ['tiao', 'pi']],
  ['调节', ['tiao', 'jie']],
  ['调整', ['tiao', 'zheng']],
  ['调换', ['tiao', 'huan']],
  ['协调', ['xie', 'tiao']],
  ['角色', ['jue', 'se']],
  ['主角', ['zhu', 'jue']],
  ['睡觉', ['shui', 'jiao']],
  ['穿着', ['chuan', 'zhuo']],
  ['穿著', ['chuan', 'zhuo']],
  ['黏着', ['nian', 'zhuo']],
  ['粘着', ['nian', 'zhuo']],
  ['朝之阳', ['zhao', 'zhi', 'yang']],
  ['朝露', ['zhao', 'lu']],
  ['朝阳', ['zhao', 'yang']],
  ['威吓', ['wei', 'he']],
  ['光栅', ['guang', 'shan']],
  ['海参', ['hai', 'shen']],
  ['关都', ['guan', 'du']],
  ['城都', ['cheng', 'du']],
  ['水都', ['shui', 'du']],
  ['饭匙', ['fan', 'chi']],
]

/**
 * 检索期宽容备选读音（仅影响 `matchPinyinScore`，不改变 `toPinyinInitials`/`toPinyinFull` 规范输出）。
 * 覆盖常见多音字、ü/u 输入习惯及玩家高频读法（如绿 lv/lu、女 nv/nu、威吓 wh/wx、藏玛然特 c/z）。
 */
const ALT_READINGS: Readonly<Record<string, readonly string[]>> = {
  绿: ['lu'],
  綠: ['lu'],
  铝: ['lu'],
  驴: ['lu'],
  驢: ['lu'],
  律: ['lu'],
  旅: ['lu'],
  滤: ['lu'],
  女: ['nu'],
  吓: ['he', 'xia'],
  嚇: ['he', 'xia'],
  藏: ['zang'],
  爪: ['zhua'],
  壳: ['qiao'],
  殼: ['qiao'],
  血: ['xie'],
  伽: ['ga'],
  长: ['zhang', 'chang'],
  長: ['zhang', 'chang'],
  重: ['chong', 'zhong'],
  弹: ['tan', 'dan'],
  彈: ['tan', 'dan'],
  弾: ['tan', 'dan'],
  调: ['tiao', 'diao'],
  調: ['tiao', 'diao'],
  乐: ['yue', 'le'],
  樂: ['yue', 'le'],
  角: ['jue', 'jiao'],
  薄: ['bao'],
  柏: ['bo'],
  钥: ['yue'],
  着: ['zhuo', 'zhe'],
  著: ['zhe', 'zhu'],
  蔓: ['wan'],
  蛸: ['xiao'],
  匙: ['shi'],
  栅: ['zha'],
  劲: ['jing'],
  秘: ['bi'],
  露: ['lou'],
  落: ['la'],
  奇: ['ji'],
  系: ['ji'],
  行: ['hang'],
  单: ['shan'],
  單: ['shan'],
  传: ['zhuan'],
  傳: ['zhuan'],
  暴: ['pu'],
  强: ['jiang'],
  強: ['jiang'],
  都: ['dou'],
  仔: ['zi'],
  降: ['xiang'],
  觉: ['jiao', 'jue'],
  覺: ['jiao', 'jue'],
  颈: ['geng'],
  和: ['huo'],
  还: ['hai'],
  還: ['hai'],
  朝: ['zhao', 'chao'],
  呱: ['gu'],
  扒: ['ba'],
  嚓: ['ca'],
  粘: ['nian'],
  黏: ['zhan'],
  参: ['can'],
  数: ['shuo'],
}

const CHAR_TO_PINYIN = new Map<string, string>()
for (const [py, chars] of Object.entries(PINYIN_GROUPS)) {
  for (const ch of chars) {
    if (!CHAR_TO_PINYIN.has(ch)) {
      CHAR_TO_PINYIN.set(ch, py)
    }
  }
}

const PHRASE_BY_FIRST_CHAR = new Map<string, Array<readonly [string, readonly string[]]>>()
for (const item of POLYPHONE_PHRASES) {
  const first = item[0][0]
  const bucket = PHRASE_BY_FIRST_CHAR.get(first)
  if (bucket) {
    bucket.push(item)
  } else {
    PHRASE_BY_FIRST_CHAR.set(first, [item])
  }
}
for (const bucket of PHRASE_BY_FIRST_CHAR.values()) {
  bucket.sort((a, b) => b[0].length - a[0].length)
}

interface PinyinToken {
  primary: string
  readings: readonly string[]
  isAscii: boolean
}

interface ParsedPinyinText {
  tokens: readonly PinyinToken[]
  hasCjk: boolean
  initials: string
  full: string
}

const MAX_CACHE_SIZE = 6000
const parseCache = new Map<string, ParsedPinyinText>()

function isCjkChar(ch: string): boolean {
  const code = ch.charCodeAt(0)
  return code >= 0x4e00 && code <= 0x9fff
}

function parsePinyinText(raw: string): ParsedPinyinText {
  const cached = parseCache.get(raw)
  if (cached) return cached

  const text = raw.normalize('NFKC')
  const tokens: PinyinToken[] = []
  let hasCjk = false
  let initials = ''
  let full = ''

  let i = 0
  while (i < text.length) {
    const ch = text[i]

    // 1. 优先尝试词组级多音字消歧
    const phraseCandidates = PHRASE_BY_FIRST_CHAR.get(ch)
    let matchedPhrase: (readonly [string, readonly string[]]) | undefined
    if (phraseCandidates) {
      for (const candidate of phraseCandidates) {
        if (text.startsWith(candidate[0], i)) {
          matchedPhrase = candidate
          break
        }
      }
    }

    if (matchedPhrase) {
      const [phrase, syllables] = matchedPhrase
      hasCjk = true
      for (let k = 0; k < phrase.length; k += 1) {
        const subCh = phrase[k]
        const primary = syllables[k]
        const alts = ALT_READINGS[subCh]
        const readings = alts
          ? Array.from(new Set([primary, ...alts]))
          : [primary]
        tokens.push({ primary, readings, isAscii: false })
        initials += primary[0]
        full += primary
      }
      i += phrase.length
      continue
    }

    // 2. 单汉字映射
    if (isCjkChar(ch)) {
      hasCjk = true
      const primary = CHAR_TO_PINYIN.get(ch)
      if (primary) {
        const alts = ALT_READINGS[ch]
        const readings = alts
          ? Array.from(new Set([primary, ...alts]))
          : [primary]
        tokens.push({ primary, readings, isAscii: false })
        initials += primary[0]
        full += primary
      }
      i += 1
      continue
    }

    // 3. ASCII 字母与数字（如 “超级喷火龙X”、“谜拟Ｑ”、“3D龙”）
    const lower = ch.toLowerCase()
    if ((lower >= 'a' && lower <= 'z') || (lower >= '0' && lower <= '9')) {
      tokens.push({ primary: lower, readings: [lower], isAscii: true })
      initials += lower
      full += lower
    }
    i += 1
  }

  const result: ParsedPinyinText = { tokens, hasCjk, initials, full }
  if (parseCache.size >= MAX_CACHE_SIZE) {
    parseCache.clear()
  }
  parseCache.set(raw, result)
  return result
}

/**
 * 检查单个汉字是否已收录于离线拼音映射表（供覆盖率自检与测试使用）。
 */
export function hasPinyinMapping(ch: string): boolean {
  if (!ch) return false
  return CHAR_TO_PINYIN.has(ch[0])
}

/**
 * 将文本转换为小写拼音首字母串（如「烈咬陆鲨」→ `lyls`，「皮卡丘」→ `pkq`，「班基拉斯」→ `bjls`）。
 * ASCII 字母与数字会转小写保留（如「超级喷火龙X」→ `cjphlx`，「谜拟Ｑ」→ `mnq`），标点与空格忽略。
 */
export function toPinyinInitials(text: string): string {
  if (!text) return ''
  return parsePinyinText(text).initials
}

/**
 * 将文本转换为无空格小写全拼（如「烈咬陆鲨」→ `lieyaolusha`，「皮卡丘」→ `pikaqiu`）。
 */
export function toPinyinFull(text: string): string {
  if (!text) return ''
  return parsePinyinText(text).full
}

function normalizeAsciiPinyinQuery(raw: string): string {
  if (!raw) return ''
  const cleaned = raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\-_'’·・.]+/g, '')
  if (!cleaned) return ''
  // 仅允许纯 ASCII 字母/数字且至少包含一个字母，绝不干扰中文、日文或纯数字编号检索
  if (!/^[a-z0-9]+$/.test(cleaned) || !/[a-z]/.test(cleaned)) {
    return ''
  }
  return cleaned
}

/**
 * 从 `startToken` 起，将查询串 `q` 按字边界音节匹配到 `tokens`。
 * 返回匹配等级分数（0 表示无法从该起点匹配）。
 */
function matchTokensFromStart(
  q: string,
  tokens: readonly PinyinToken[],
  startToken: number,
  isFromBeginning: boolean,
): number {
  const qLen = q.length
  const tLen = tokens.length
  let best = 0
  const visited = new Set<number>()

  // mode 位掩码：1=出现过完整多字母音节匹配，2=出现过首字母简写，4=末段为不完整全拼前缀
  const dfs = (qIdx: number, tIdx: number, mode: number) => {
    if (best === 100) return
    if (qIdx === qLen) {
      const reachedEnd = tIdx === tLen
      const usedInitialOnly = (mode & 2) !== 0
      const usedFull = (mode & 1) !== 0
      const usedPartial = (mode & 4) !== 0

      if (isFromBeginning) {
        if (reachedEnd && !usedInitialOnly && !usedPartial) {
          best = Math.max(best, 100)
        } else if (reachedEnd && !usedFull && !usedPartial) {
          best = Math.max(best, 95)
        } else if (reachedEnd) {
          best = Math.max(best, 88)
        } else if (!usedInitialOnly) {
          best = Math.max(best, 80)
        } else if (!usedFull && !usedPartial) {
          best = Math.max(best, 72)
        } else {
          best = Math.max(best, 65)
        }
      } else {
        // 中间字起点（要求调用方保证 qLen >= 3）
        if (!usedInitialOnly) {
          best = Math.max(best, 52)
        } else {
          best = Math.max(best, 40)
        }
      }
      return
    }

    if (tIdx >= tLen) return

    const stateKey = ((qIdx * (tLen + 1) + tIdx) << 3) | mode
    if (visited.has(stateKey)) return
    visited.add(stateKey)

    const token = tokens[tIdx]
    const remLen = qLen - qIdx

    for (const r of token.readings) {
      if (r[0] !== q[qIdx]) continue

      if (token.isAscii) {
        // ASCII 单字符：同时兼容全拼流与首字母流（不污染 mode 标记）
        dfs(qIdx + 1, tIdx + 1, mode)
        continue
      }

      // 分支 A：消费完整音节（如 "pika" 中的 "pi"）
      if (remLen >= r.length && q.startsWith(r, qIdx)) {
        const nextMode = r.length > 1 ? mode | 1 : mode
        dfs(qIdx + r.length, tIdx + 1, nextMode)
      }

      // 分支 B：查询剩余段是当前音节的前缀（如 "penhu" 中最后的 "hu" 匹配 "huo"）
      if (remLen >= 2 && remLen < r.length && r.startsWith(q.slice(qIdx))) {
        dfs(qLen, tIdx + 1, mode | 1 | 4)
      }

      // 分支 C：仅消费首字母（如 "pkq" 中的 "p" 匹配 "pi"）
      if (r.length > 1) {
        dfs(qIdx + 1, tIdx + 1, mode | 2)
      }
    }
  }

  dfs(0, startToken, 0)
  return best
}

/**
 * 计算纯 ASCII 字母查询与目标中文文本的拼音匹配权重（0 表示不匹配，最高 100）。
 *
 * 分数阶梯：
 * - 100：全拼完全相等（如 `pikaqiu` -> `皮卡丘`，`lvmaochong` / `lumaochong` -> `绿毛虫`）
 * -  95：首字母串完全相等（如 `pkq` -> `皮卡丘`，`lyls` -> `烈咬陆鲨`，`bjls` -> `班基拉斯`）
 * -  88：混合全拼/首字母完整覆盖至末字（如 `lieyaols` -> `烈咬陆鲨`）
 * -  80：全拼前缀匹配（如 `pika` -> `皮卡丘`，`penhuo` -> `喷火龙`）
 * -  72：首字母前缀匹配（长度 >= 2，如 `pk` -> `皮卡丘`）
 * -  65：混合音节前缀匹配（如 `penhl` -> `喷火龙`）
 * -  52：中间字起点的全拼连续匹配（长度 >= 3，如 `lusha` -> `烈咬陆鲨`）
 * -  40：中间字起点的首字母连续匹配（长度 >= 3，如 `phl` -> `超级喷火龙X`）
 * -  20：单字母首字匹配（如 `p` -> `皮卡丘`）
 */
export function matchPinyinScore(query: string, text: string): number {
  const q = normalizeAsciiPinyinQuery(query)
  if (!q || !text) return 0

  const parsed = parsePinyinText(text)
  if (!parsed.hasCjk || parsed.tokens.length === 0) return 0

  if (q.length === 1) {
    const first = parsed.tokens[0]
    return first.readings.some((r) => r[0] === q[0]) ? 20 : 0
  }

  // 1. 从首字开始匹配（最优先）
  const headScore = matchTokensFromStart(q, parsed.tokens, 0, true)
  if (headScore > 0) return headScore

  // 2. 长度 >= 3 时允许从中间汉字边界开始匹配（如 `phl` 匹配 `超级喷火龙X`，`lusha` 匹配 `烈咬陆鲨`）
  if (q.length >= 3) {
    let bestMid = 0
    for (let start = 1; start < parsed.tokens.length; start += 1) {
      const s = matchTokensFromStart(q, parsed.tokens, start, false)
      if (s > bestMid) {
        bestMid = s
        if (bestMid >= 52) break
      }
    }
    return bestMid
  }

  return 0
}
