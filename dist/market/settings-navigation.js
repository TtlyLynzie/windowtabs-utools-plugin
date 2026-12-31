// Reference module. No DOM or IPC dependencies.
(function (root) {
  "use strict";
  const pages = [
    ["apps","应用管理","窗口管理"], ["workspaces","工作区","窗口管理"],
    ["appearance","标签外观","个性化"], ["colors","主题配色","个性化"],
    ["behavior","交互行为","操作"], ["shortcuts","快捷键","操作"],
    ["general","常规设置","底部"], ["help","帮助与关于","底部"]
  ];
  const sections = [];
  const add = (page, id, label, paths, edge = null) =>
    sections.push({page,id,label,edge,paths:paths.split(" ")});
  const prefix = (base, names) => names.split(" ").map(k=>base+k).join(" ");
  const layout = (id,label,paths,edge) => add("appearance",id,label,paths,edge);
  layout("edges","启用位置","TabEdges");
  layout("tools","全局工具按钮","ToolButtonsPosition "+prefix("ToolButtonItems.",
    "GroupMenu Settings SnapLeft SnapRight SnapUp SnapDown SnapTopLeft SnapTopRight SnapBottomLeft SnapBottomRight SnapMaximize CloseAll"));
  layout("icons","标签按钮","TabCloseButton TabPinButton");
  layout("visibility","场景隐藏","HideTabsOnFullscreen HideTabsWhileMoving");
  for (const edge of ["Top","Left","Right","Bottom"]) {
    const side = names => prefix("TabEdge"+edge+".",names);
    const top = edge==="Top";
    layout("position","位置与排列",top ? "TabVerticalDirection TabEdgeTop.tabPlacement" :
      side("tabDirection tabPlacement "+(edge==="Bottom"?"tabTextBottomInside":"tabText")),edge);
    layout("size","形状与尺寸",prefix(top?"TabAppearance.":"TabEdge"+edge+".",
      "tabShape tabHeight tabMaxWidth tabPinnedTabWidth tabPinnedTabWidthIcon"),edge);
    layout("spacing","间距与偏移",top ? prefix("TabAppearance.",
      "tabOverlap tabHeightOffset tabIndentNormal tabIndentNormalRight tabIndentFlipped tabIndentFlippedRight") :
      side("tabOverlap tabOutsideDistanceStart tabOutsideDistanceEnd tabInsideDistanceStart tabInsideDistanceEnd"),edge);
    layout("buttons","本边按钮",side("addTabButton closeAllButtonStart closeAllButtonEnd"),edge);
    layout("hide","本边隐藏",top?"HideTabsWhenDownByDefault HideTabsDelayMilliseconds":
      side("hideTabsWhenDownByDefault hideTabsDelayMilliseconds"),edge);
  }
  const palette = (base,states) => states.flatMap(state =>
    ["TabColor","TextColor","BorderColor"].map(part=>"TabAppearance."+base+state+part)).join(" ");
  add("colors","tabs","标签状态",palette("tab",["Normal","Selected","MouseOver","Active","Flash"]));
  add("colors","bar","标签栏","TabAppearance.tabBarBackgroundColor TabAppearance.tabBarBorderColor");
  add("colors","add","添加按钮",palette("addTabButton",["Normal","MouseOver"]));
  add("colors","close","关闭全部按钮",palette("closeAllTabsButton",["Normal","MouseOver"]));
  add("behavior","mouse","鼠标操作","EnableHoverActivate EnableWheelSwitchTab");
  add("behavior","preview","窗口预览","EnableTabPreview TabPreviewDelay TabPreviewSize");
  add("behavior","snap","窗口吸附","SnapDetectionMode SnapAnimation SnapButtonMoveCursor SnapTabHeightMargin SnapTabMarginMode SnapTabMarginDelayMilliseconds ChangeTabPositionOnSnap");
  add("behavior","drag","拖动与分离","LockWindowPosition SnapOnDragDetach");
  add("behavior","actions","标签操作","HideGroupItemsInTabMenu CloseAllTabsButtonMode");
  add("shortcuts","switch","标签切换","HotKeys.nextTab HotKeys.prevTab");
  add("shortcuts","actions","标签操作","HotKeys.newTabRight HotKeys.closeAllTabs");
  add("shortcuts","snap","窗口吸附",prefix("HotKeys.",
    "stepSnapLeft stepSnapRight stepSnapUp stepSnapDown snapTopLeft snapTopRight snapBottomLeft snapBottomRight snapMaximize"));
  add("shortcuts","digits","数字快捷键","EnableCtrlNumberHotKey EnableAltNumberHotKey "+
    Array.from({length:9},(_,i)=>"HotKeys.activateTab"+(i+1)).join(" "));
  add("general","defaults","默认规则","EnableTabbingByDefault");
  add("general","taskbar","任务栏","GroupTaskbarButtons TaskbarOrderMode TaskbarOrderDelayMilliseconds");
  add("general","display","界面显示","EnableDarkMode");
  const hidden = { RunAtStartup:"保留旧设置，插件不提供开机启动开关" };
  const navigation = {pages,sections,hidden};
  if (typeof module==="object" && module.exports) module.exports=navigation;
  else root.WindowTabsNavigation=navigation;
})(globalThis);
